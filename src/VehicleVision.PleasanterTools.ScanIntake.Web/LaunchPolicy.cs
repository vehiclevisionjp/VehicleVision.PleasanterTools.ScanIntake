using System.Text.Json.Serialization;
using VehicleVision.PleasanterTools.ScanIntake.Core;

namespace VehicleVision.PleasanterTools.ScanIntake.Web;

internal sealed record ScanDefaults(string? Format, string? Quality, string? Color, string? Side,
    string? PaperSize = null, string? BlankPageSkip = null, string? Rotation = null, string? Deskew = null, string? Compression = null)
{
    internal static readonly string[] DetailParameters = ["paperSize", "blankPageSkip", "rotation", "deskew", "compression"];

    [JsonIgnore]
    public bool IsValid => Format is null or "pdf" or "jpeg" && Quality is null or "auto" or "normal" or "fine" or "superfine" &&
        Color is null or "auto" or "color" or "gray" && Side is null or "auto" or "duplex" or "simplex" &&
        IsValidDetail("paperSize", PaperSize) && IsValidDetail("blankPageSkip", BlankPageSkip) &&
        IsValidDetail("rotation", Rotation) && IsValidDetail("deskew", Deskew) && IsValidDetail("compression", Compression);

    internal static bool IsValidDetail(string key, string? value) => value is null or "default" || key switch
    {
        "paperSize" => value is "auto" or "a4" or "a5" or "a6" or "b5" or "b6" or "postcard" or "card" or "letter" or "legal",
        "blankPageSkip" or "deskew" => value is "on" or "off",
        "rotation" => value is "auto" or "none" or "right-top" or "half-side" or "left-top" or "right-side" or "half-top" or "left-side",
        "compression" => value is "1" or "2" or "3" or "4" or "5",
        _ => false
    };
}

internal sealed record LaunchPolicy(string[] Modes, string[] Overrides, string[] SaveModes)
{
    private static readonly string[] Parameters = ["attachment", "field", "format", "quality", "color", "side", .. ScanDefaults.DetailParameters];
    public static LaunchPolicy Default { get; } = new(["profile"], [], ["api"]);

    [JsonIgnore]
    public bool IsValid => Modes is { Length: > 0 } && Modes.All(mode => mode is "profile" or "parameters" or "profile-with-parameters") &&
        Overrides is not null && Overrides.All(Parameters.Contains) &&
        SaveModes is { Length: > 0 } && SaveModes.All(mode => mode is "api" or "form");

    public string[] AllowedOverrides(IntakeProfile profile) => profile.OverrideParameters is null ? Overrides
        : Overrides.Intersect(profile.OverrideParameters, StringComparer.Ordinal).ToArray();

    public void RequireLaunch(IQueryCollection query, ProfileBook book)
    {
        ValidateScanDetails(query);
        var supplied = Parameters.Where(query.ContainsKey).ToArray();
        var profileId = query["profileId"].ToString();
        var mode = supplied.Length == 0 ? "profile" : profileId.Length == 0 ? "parameters" : "profile-with-parameters";
        var saveMode = query["mode"] == "form" ? "form" : "api";
        if (!Modes.Contains(mode) || !SaveModes.Contains(saveMode))
        {
            throw new IntakeException(403, "組織の設定では、この起動方法または保存方法は許可されていません。");
        }
        if (mode == "parameters" && (string.IsNullOrWhiteSpace(query["siteId"]) || string.IsNullOrWhiteSpace(query["attachment"])))
        {
            throw new IntakeException(400, "URLで設定を指定する場合は、サイトIDと添付欄を指定してください。");
        }
        if (profileId.Length > 0)
        {
            var profile = book.Profiles.FirstOrDefault(entry => entry.Id == profileId)
                ?? throw new IntakeException(404, "指定された設定IDが見つかりません。");
            if (supplied.Except(AllowedOverrides(profile), StringComparer.Ordinal).Any())
            {
                throw new IntakeException(403, "この設定IDでは指定された値をURLで上書きできません。");
            }
        }
    }

    public void RequireFormOnlyDetails(IQueryCollection query)
    {
        ValidateScanDetails(query);
        if (ScanDefaults.DetailParameters.Where(query.ContainsKey).Except(Overrides, StringComparer.Ordinal).Any())
        {
            throw new IntakeException(403, "組織の設定では、この詳細設定をURLで指定できません。");
        }
    }

    private static void ValidateScanDetails(IQueryCollection query)
    {
        foreach (var key in ScanDefaults.DetailParameters)
        {
            if (query.TryGetValue(key, out var values) && (values.Count != 1 || !ScanDefaults.IsValidDetail(key, values.ToString())))
            {
                throw new IntakeException(400, "URLの読み取り条件を確認してください。");
            }
        }
    }

    public void RequireApi(string? mode, string? id)
    {
        mode ??= "profile";
        if (!SaveModes.Contains("api") || !Modes.Contains(mode) || (mode == "parameters" && id is not null) ||
            (mode == "profile-with-parameters" && id is null))
        {
            throw new IntakeException(403, "組織の設定では、この起動方法または保存方法は許可されていません。");
        }
    }
}
