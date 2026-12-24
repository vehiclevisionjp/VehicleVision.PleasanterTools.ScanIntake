param([string]$Version = '', [switch]$LocalDeployment)
# Windows と Linux 共通の .NET 10 ランタイム依存配布物を生成する。
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
$packageRoot = Join-Path $repoRoot ('artifacts/package-' + [Guid]::NewGuid().ToString('N'))
$appDirectory = Join-Path $packageRoot 'app'
$project = Join-Path $repoRoot 'src/VehicleVision.PleasanterTools.ScanIntake.Web/VehicleVision.PleasanterTools.ScanIntake.Web.csproj'
$versionArguments = @()
[xml]$props = Get-Content -LiteralPath (Join-Path $repoRoot 'Directory.Build.props') -Raw
$zipVersion = if ($Version) { $Version } else { $props.SelectSingleNode('//VersionPrefix').InnerText.Trim() }
$zipName = "VehicleVision.PleasanterTools.ScanIntake-$zipVersion-portable.zip"
if ($Version) { $versionArguments = @("-p:Version=$Version") }
dotnet publish $project -c Release --no-restore --no-self-contained -p:UseAppHost=false -p:DebugType=None -p:DebugSymbols=false -o $appDirectory @versionArguments
if ($LASTEXITCODE -ne 0) { throw '配布物の生成に失敗しました。' }
$launcherSource = Join-Path $repoRoot 'integrations/pleasanter/ExtendedScripts/ScanIntake.js'
$launcher = [IO.File]::ReadAllText($launcherSource)
$launcherMarker = 'const globalFormUrl = null;'
if (!$launcher.Contains($launcherMarker)) { throw '全体配信用スクリプトの設定を確認してください。' }
$launcher = $launcher.Replace($launcherMarker, "const globalFormUrl = new URL('.', import.meta.url).pathname;")
[IO.File]::WriteAllText((Join-Path $appDirectory 'wwwroot/form-launcher.mjs'), $launcher)
foreach ($file in @('LICENSE', 'LICENSING.md', 'LICENSE-COMMERCIAL.md', 'NOTICE', 'README.md', 'settings.example.json')) {
    Copy-Item -LiteralPath (Join-Path $repoRoot $file) -Destination $appDirectory
}
Copy-Item -LiteralPath (Join-Path $repoRoot '_documents') -Destination $appDirectory -Recurse
$forbidden = Get-ChildItem -LiteralPath $appDirectory -Recurse -File -Force | Where-Object {
    $_.Name -in @('appsettings.Local.json', 'settings.local.json', '.env', '.gitmodules', '.git', 'scansnap.websdk.js', 'scansnap.js') -or
    $_.Extension -in @('.pfx', '.pem', '.key', '.pdb') -or $_.FullName -match '[/\\](_reference|\.git)[/\\]'
}
if ($forbidden) { throw '配布対象外の設定・秘密・参照ソース・Git メタデータ・pdb が検出されました。' }
if ($LocalDeployment) {
    Set-Content -LiteralPath (Join-Path $appDirectory 'BUILD.txt') -Value 'Direct deployment: not a verified release' -Encoding utf8
    $zipName = $zipName.Replace('-portable.zip', '-direct.zip')
} else {
    $commit = git -C $repoRoot rev-parse HEAD
    if ($LASTEXITCODE -ne 0) { throw 'ソースのコミットを確認できません。' }
    Set-Content -LiteralPath (Join-Path $appDirectory 'BUILD.txt') -Value @(
        "Commit: $commit", "Source: https://github.com/vehiclevisionjp/VehicleVision.PleasanterTools.ScanIntake/tree/$commit"
    ) -Encoding utf8
}
$zipPath = Join-Path $packageRoot $zipName
[System.IO.Compression.ZipFile]::CreateFromDirectory($appDirectory, $zipPath)
$checksumPath = "$zipPath.sha256"
$checksum = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath $checksumPath -Value "$checksum  $zipName" -Encoding utf8NoBOM
if ($env:GITHUB_OUTPUT) { Add-Content -LiteralPath $env:GITHUB_OUTPUT -Value @("directory=$appDirectory", "zip=$zipPath", "checksum=$checksumPath") -Encoding utf8 }
Write-Output "配布 ZIP: $zipPath"
