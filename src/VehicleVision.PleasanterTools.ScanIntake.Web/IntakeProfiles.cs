using System.Text.Json;
using VehicleVision.PleasanterTools.ScanIntake.Core;

namespace VehicleVision.PleasanterTools.ScanIntake.Web;

internal sealed record IntakeProfile(string Id, string Revision, long SiteId, string Label,
    string[] Attachments, string[] Fields, ScanDefaults? Scan = null, string[]? OverrideParameters = null);

internal sealed record ProfileBook(string Revision, IntakeProfile[] Profiles);

internal sealed record ProfileEdit(string Revision, string? Id, long SiteId, string? Label,
    string[]? Attachments, string[]? Fields, ScanDefaults? Scan = null, string[]? OverrideParameters = null);

internal sealed class IntakeProfiles
{
    private readonly Dictionary<long, SiteTarget> catalog;
    private readonly ProfileBook defaults;
    private readonly string? path;

    public IntakeProfiles(SiteTarget[] targets, string? path, string webRoot)
    {
        catalog = targets.ToDictionary(target => target.SiteId);
        defaults = new("initial", targets.Select(target => new IntakeProfile($"site-{target.SiteId}", "initial",
            target.SiteId, target.Label, [.. target.Attachments.Keys], target.Fields is null ? [] : [.. target.Fields.Keys])).ToArray());
        if (!string.IsNullOrWhiteSpace(path))
        {
            if (!Path.IsPathFullyQualified(path))
            {
                throw new InvalidOperationException("取り込み設定の保存先には絶対パスを指定してください。");
            }
            this.path = Path.GetFullPath(path);
            var relative = Path.GetRelativePath(webRoot, this.path);
            if (!Path.IsPathRooted(relative) && relative != ".." && !relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal))
            {
                throw new InvalidOperationException("取り込み設定は公開用ディレクトリの外に保存してください。");
            }
            Directory.CreateDirectory(Path.GetDirectoryName(this.path)!);
        }
    }

    public bool CanWrite => path is not null;
    public IEnumerable<SiteTarget> Catalog => catalog.Values.Select(target => target with { Fields = target.Fields ?? [] });

    public async Task<ProfileBook> ReadAsync(CancellationToken token)
    {
        if (path is null)
        {
            return defaults;
        }
        try
        {
            await using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
            return await JsonSerializer.DeserializeAsync<ProfileBook>(stream, JsonSerializerOptions.Web, token)
                ?? throw new JsonException();
        }
        catch (FileNotFoundException)
        {
            return defaults;
        }
        catch (Exception error) when (error is IOException or JsonException or UnauthorizedAccessException)
        {
            throw new IntakeException(503, "取り込み設定を読み込めませんでした。");
        }
    }

    public SiteTarget Describe(IntakeProfile profile)
    {
        if (!catalog.TryGetValue(profile.SiteId, out var site) || profile.Attachments.Length == 0 ||
            profile.Attachments.Any(column => !site.Attachments.ContainsKey(column)) ||
            profile.Fields.Any(column => site.Fields?.ContainsKey(column) != true))
        {
            throw new IntakeException(400, "許可されたサイトID・添付欄・更新項目を指定してください。");
        }
        return new(profile.SiteId, profile.Label,
            profile.Attachments.ToDictionary(column => column, column => site.Attachments[column]),
            profile.Fields.ToDictionary(column => column, column => site.Fields![column]));
    }

    public async Task<SiteTarget> ResolveAsync(long siteId, string? id, string? revision, string? mode, CancellationToken token)
    {
        if (mode == "parameters")
        {
            return catalog.TryGetValue(siteId, out var site) ? site : throw new IntakeException(403, "許可されたサイトIDを指定してください。");
        }
        var book = await ReadAsync(token);
        var profile = book.Profiles.FirstOrDefault(entry => entry.Id == (id ?? $"site-{siteId}") && entry.SiteId == siteId);
        if (profile is null || (id is null && profile.Revision != "initial"))
        {
            throw new IntakeException(403, "取り込み設定を選択してください。");
        }
        if (id is not null && profile.Revision != revision)
        {
            throw new IntakeException(409, "取り込み設定が変更されました。画面を開き直してください。");
        }
        return Describe(profile);
    }

    public async Task<ProfileBook> SaveAsync(ProfileEdit input, LaunchPolicy policy, CancellationToken token)
    {
        if (path is null)
        {
            throw new IntakeException(403, "取り込み設定の編集は無効です。");
        }
        var label = input.Label?.Trim();
        if (string.IsNullOrEmpty(label) || label.Length > 100 || label.Any(char.IsControl) ||
            input.Attachments is not { Length: > 0 and <= 100 } || input.Fields is not { Length: <= 100 } ||
            input.Attachments.Concat(input.Fields).Any(string.IsNullOrWhiteSpace) || input.Scan is { IsValid: false } ||
            input.OverrideParameters?.Any(parameter => !policy.Overrides.Contains(parameter)) == true)
        {
            throw new IntakeException(400, "設定名・添付欄・更新項目を確認してください。");
        }
        var revision = Guid.NewGuid().ToString("N");
        var profile = new IntakeProfile(input.Id ?? revision, revision, input.SiteId, label,
            input.Attachments.Distinct(StringComparer.Ordinal).ToArray(), input.Fields.Distinct(StringComparer.Ordinal).ToArray(),
            input.Scan, input.OverrideParameters?.Distinct(StringComparer.Ordinal).ToArray());
        Describe(profile);

        var pending = path + ".pending";
        try
        {
            await using var lease = new FileStream(path + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
            var current = await ReadAsync(token);
            if (current.Revision != input.Revision)
            {
                throw new IntakeException(409, "別の変更が保存されました。設定を開き直してください。");
            }
            var profiles = current.Profiles.ToList();
            var index = profiles.FindIndex(entry => entry.Id == profile.Id);
            if (input.Id is not null && index < 0)
            {
                throw new IntakeException(404, "編集する取り込み設定が見つかりません。");
            }
            if (profiles.Any(entry => entry.Id != profile.Id && entry.SiteId == profile.SiteId &&
                entry.Label.Equals(profile.Label, StringComparison.OrdinalIgnoreCase)))
            {
                throw new IntakeException(409, "このサイトに同じ名前の取り込み設定があります。");
            }
            if (index < 0)
            {
                if (profiles.Count >= 100)
                {
                    throw new IntakeException(400, "取り込み設定は100件まで登録できます。");
                }
                profiles.Add(profile);
            }
            else
            {
                profiles[index] = profile;
            }
            var next = new ProfileBook(revision, [.. profiles]);
            await using (var output = new FileStream(pending, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                await JsonSerializer.SerializeAsync(output, next, JsonSerializerOptions.Web, token);
                output.Flush(flushToDisk: true);
            }
            File.Move(pending, path, overwrite: true);
            return next;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            throw new IntakeException(503, "取り込み設定を保存できませんでした。設定を開き直してください。");
        }
    }
}
