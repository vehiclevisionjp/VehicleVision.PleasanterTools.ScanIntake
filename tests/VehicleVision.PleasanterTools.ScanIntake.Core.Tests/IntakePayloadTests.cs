using System.Text.Json.Nodes;
using VehicleVision.PleasanterTools.ScanIntake.Core;

namespace VehicleVision.PleasanterTools.ScanIntake.Core.Tests;

public class IntakePayloadTests
{
    private static readonly SiteTarget Target = new(100, "書類",
        new() { ["AttachmentsB"] = "原本" }, new() { ["DescriptionA"] = "備考", ["CheckA"] = "確認" });
    private static readonly IntakeFile Pdf = new("test.pdf", Convert.ToBase64String("%PDF-test"u8));

    [Fact]
    public void 添付列と更新項目を標準API用に変換する()
    {
        var request = new IntakeRequest(100, 400, "AttachmentsB", [Pdf],
            new JsonObject { ["DescriptionA"] = "メモ", ["CheckA"] = false });

        var result = IntakePayload.Build(request, Target);

        Assert.Equal("test.pdf", result["AttachmentsHash"]?["AttachmentsB"]?[0]?["Name"]?.GetValue<string>());
        Assert.Equal("application/pdf", result["AttachmentsHash"]?["AttachmentsB"]?[0]?["ContentType"]?.GetValue<string>());
        Assert.Equal("メモ", result["DescriptionHash"]?["DescriptionA"]?.GetValue<string>());
        Assert.False(result["CheckHash"]?["CheckA"]?.GetValue<bool>());
    }

    [Fact]
    public void 許可外の列や異なる内容のファイルは拒否する()
    {
        var request = new IntakeRequest(100, 400, "AttachmentsB", [Pdf], null);
        var forbiddenColumn = request with { Column = "AttachmentsA" };
        var forbiddenField = request with { Fields = new JsonObject { ["Title"] = "対象外" } };
        var invalidFile = request with { Files = [Pdf with { Base64 = Convert.ToBase64String("not a pdf"u8) }] };

        Assert.Equal(400, Assert.Throws<IntakeException>(() => IntakePayload.Build(forbiddenColumn, Target)).Status);
        Assert.Equal(400, Assert.Throws<IntakeException>(() => IntakePayload.Build(forbiddenField, Target)).Status);
        Assert.Equal(400, Assert.Throws<IntakeException>(() => IntakePayload.Build(invalidFile, Target)).Status);
    }
}
