using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace VehicleVision.PleasanterTools.ScanIntake.Core;

public sealed record IntakeSettings(SiteTarget[] Targets)
{
    public static void Validate(SiteTarget[] targets)
    {
        if (targets.Length == 0 || targets.Select(target => target.SiteId).Distinct().Count() != targets.Length ||
            targets.Any(target => target.SiteId <= 0 || string.IsNullOrWhiteSpace(target.Label) ||
                target.Attachments is null || target.Attachments.Count == 0 ||
                target.Attachments.Any(pair => !IntakePayload.IsAttachmentColumn(pair.Key) || string.IsNullOrWhiteSpace(pair.Value)) ||
                target.Fields?.Any(pair => !IntakePayload.IsFieldColumn(pair.Key) || string.IsNullOrWhiteSpace(pair.Value)) == true))
        {
            throw new InvalidOperationException("対象サイトと列の設定を確認してください。");
        }
    }
}

public sealed record SiteTarget(long SiteId, string Label, Dictionary<string, string> Attachments, Dictionary<string, string>? Fields);
public sealed record RecordQuery(long SiteId, long? RecordId, int Offset, string? ProfileId = null, string? ProfileRevision = null,
    string? LaunchMode = null);
public sealed record IntakeRequest(long SiteId, long RecordId, string Column, IntakeFile[] Files, JsonObject? Fields,
    string? ProfileId = null, string? ProfileRevision = null, string? LaunchMode = null);
public sealed record IntakeFile(string Name, string Base64);
public sealed record RecordChoice(long Id, string Title);
public sealed record RecordPage(IReadOnlyList<RecordChoice> Records, int? Next);
public sealed class IntakeException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

internal static partial class IntakePayload
{
    internal const int MaxFileBytes = 15 * 1024 * 1024;

    [GeneratedRegex("^Attachments[A-Z]{1,2}$")]
    private static partial Regex AttachmentPattern();

    [GeneratedRegex("^(Class|Description|Num|Date|Check)[A-Z]{1,2}$")]
    private static partial Regex FieldPattern();

    internal static bool IsAttachmentColumn(string name) => AttachmentPattern().IsMatch(name);
    internal static bool IsFieldColumn(string name) => name is "Title" or "Body" || FieldPattern().IsMatch(name);

    internal static JsonObject Build(IntakeRequest input, SiteTarget target)
    {
        if (string.IsNullOrEmpty(input.Column) || !target.Attachments.ContainsKey(input.Column))
        {
            throw new IntakeException(400, "添付欄を選択してください。");
        }
        if (input.Files is null || input.Files.Length is < 1 or > 20)
        {
            throw new IntakeException(400, "ファイルを1〜20件指定してください。");
        }

        var attachments = new JsonArray();
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long total = 0;
        foreach (var file in input.Files)
        {
            var (attachment, size) = ParseFile(file);
            total += size;
            if (total > MaxFileBytes)
            {
                throw new IntakeException(413, "ファイルの合計は15 MiB以下にしてください。");
            }
            if (!names.Add(file.Name))
            {
                throw new IntakeException(400, "同名ファイルがあります。名前を変えてください。");
            }
            attachments.Add(attachment);
        }
        var result = new JsonObject { ["AttachmentsHash"] = new JsonObject { [input.Column] = attachments } };
        foreach (var (column, value) in input.Fields ?? [])
        {
            if (target.Fields?.ContainsKey(column) != true || value is not JsonValue scalar)
            {
                throw new IntakeException(400, "設定で許可されていない項目か、値が無効です。");
            }
            var kind = FieldPattern().Match(column).Groups[1].Value;
            ValidateField(kind, scalar);
            if (kind.Length == 0)
            {
                result[column] = scalar.DeepClone();
            }
            else
            {
                var key = kind + "Hash";
                if (result[key] is not JsonObject hash)
                {
                    hash = [];
                    result[key] = hash;
                }
                hash[column] = scalar.DeepClone();
            }
        }
        return result;
    }

    private static void ValidateField(string kind, JsonValue value)
    {
        var valid = kind switch
        {
            "Num" => value.TryGetValue<decimal>(out _),
            "Check" => value.TryGetValue<bool>(out _),
            "Date" => value.TryGetValue<string>(out var date) &&
                (date.Length == 0 || DateOnly.TryParseExact(date, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.None, out _)),
            _ => value.TryGetValue<string>(out var text) && text.Length <= 10_000
        };
        if (!valid)
        {
            throw new IntakeException(400, "項目の入力値が無効です。");
        }
    }

    private static (JsonObject Attachment, int Size) ParseFile(IntakeFile? file)
    {
        if (file is null || string.IsNullOrWhiteSpace(file.Name) || file.Name.Length > 180 ||
            file.Name.Any(c => char.IsControl(c) || "\\/:*?\"<>|".Contains(c)) || string.IsNullOrWhiteSpace(file.Base64))
        {
            throw new IntakeException(400, "ファイル名またはファイル形式が無効です。");
        }
        byte[] bytes;
        try
        {
            bytes = Convert.FromBase64String(file.Base64);
        }
        catch (FormatException)
        {
            throw new IntakeException(400, "ファイル形式が無効です。");
        }
        var ext = Path.GetExtension(file.Name).ToLowerInvariant();
        var contentType = ext switch
        {
            ".pdf" when bytes.AsSpan().StartsWith("%PDF-"u8) => "application/pdf",
            ".jpg" or ".jpeg" when bytes.Length >= 3 && bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255 => "image/jpeg",
            _ => throw new IntakeException(400, "PDFまたはJPEGを指定してください。")
        };
        return (new() { ["Name"] = file.Name, ["ContentType"] = contentType, ["Base64"] = Convert.ToBase64String(bytes) }, bytes.Length);
    }
}
