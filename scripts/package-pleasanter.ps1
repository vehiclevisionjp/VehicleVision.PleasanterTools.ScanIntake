# Pleasanterに置く連携ファイルだけを独立したZIPにまとめる。
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root ('artifacts/pleasanter-' + [Guid]::NewGuid().ToString('N'))
$bundle = Join-Path $out 'bundle'
$null = New-Item -ItemType Directory -Path $bundle
Get-ChildItem -LiteralPath (Join-Path $root 'integrations/pleasanter') | Copy-Item -Destination $bundle -Recurse
foreach ($file in @('LICENSE', 'LICENSE-COMMERCIAL.md', 'LICENSING.md', 'NOTICE')) {
    Copy-Item -LiteralPath (Join-Path $root $file) -Destination $bundle
}
$zip = Join-Path $out 'PleasanterTools.ScanIntake-PleasanterExtensions.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($bundle, $zip)
Write-Output $zip
