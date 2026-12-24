using System.Text.Json.Nodes;
using VehicleVision.PleasanterTools.DotNetClient;

namespace VehicleVision.PleasanterTools.ScanIntake.Core;

public sealed class ScanIntakeService(PleasanterClientFactory factory, string baseUrl, IntakeSettings settings)
{
    private readonly Dictionary<long, SiteTarget> targets = settings.Targets.ToDictionary(target => target.SiteId);

    public async Task<RecordPage> FindAsync(RecordQuery query, string apiKey, CancellationToken cancellationToken)
    {
        var target = Target(query.SiteId);
        if (query.RecordId is <= 0 || query.Offset < 0)
        {
            throw new IntakeException(400, "正しいIDまたはページを指定してください。");
        }

        var client = CreateClient(apiKey);
        var response = await PostAsync(client, query.RecordId ?? target.SiteId, "get",
            query.RecordId.HasValue ? null : new JsonObject { ["Offset"] = query.Offset }, cancellationToken);
        var data = Data(response);
        var rows = data.OfType<JsonObject>()
            .Where(row => Number(row["SiteId"]) == target.SiteId)
            .Select(row => new RecordChoice(Number(row["IssueId"] ?? row["ResultId"]), Text(row["Title"]) ?? ""))
            .Where(row => row.Id > 0 && (!query.RecordId.HasValue || query.RecordId.Value == row.Id))
            .ToArray();
        var next = (long)query.Offset + data.Count;
        return new(rows, query.RecordId is null && data.Count > 0 && next <= int.MaxValue &&
            next < Number(response.Body?["Response"]?["TotalCount"]) ? (int)next : null);
    }

    public async Task<RecordChoice> AttachAsync(IntakeRequest input, string apiKey, CancellationToken cancellationToken)
    {
        var target = Target(input.SiteId);
        if (input.RecordId <= 0)
        {
            throw new IntakeException(400, "レコードを選択してください。");
        }
        var payload = IntakePayload.Build(input, target);
        var client = CreateClient(apiKey);
        var lookup = await PostAsync(client, input.RecordId, "get", null, cancellationToken);
        var row = Data(lookup).OfType<JsonObject>().FirstOrDefault(row => Number(row["SiteId"]) == target.SiteId &&
            Number(row["IssueId"] ?? row["ResultId"]) == input.RecordId)
            ?? throw new IntakeException(404, "このサイトに対象レコードがありません。");
        if (row["AttachmentsHash"]?[input.Column] is JsonArray existing)
        {
            var registered = existing.OfType<JsonObject>().Select(item => Text(item["Name"])).ToHashSet(StringComparer.OrdinalIgnoreCase);
            if (input.Files.Any(file => registered.Contains(file.Name)))
            {
                throw new IntakeException(409, "同名ファイルが登録済みです。ファイルを確認してください。");
            }
        }
        var result = await PostAsync(client, input.RecordId, "update", payload, cancellationToken);
        if (result.Id != input.RecordId)
        {
            throw new IntakeException(502, "保存結果が不明です。再送する前にPleasanterを確認してください。");
        }
        return new(input.RecordId, Text(row["Title"]) ?? "");
    }

    private PleasanterApiClient CreateClient(string apiKey) => factory.Create(new PleasanterOptions
    {
        BaseUrl = baseUrl,
        ApiKey = apiKey,
        Timeout = TimeSpan.FromSeconds(30)
    });

    private SiteTarget Target(long siteId) => targets.TryGetValue(siteId, out var target) ? target
        : throw new IntakeException(403, "設定されたサイトを選んでください。");

    private static long Number(JsonNode? value) => value is JsonValue scalar && scalar.TryGetValue<long>(out var number) ? number : 0;
    private static string? Text(JsonNode? value) => value is JsonValue scalar && scalar.TryGetValue<string>(out var text) ? text : null;
    private static JsonArray Data(PleasanterResponse response) => response.Body?["Response"]?["Data"] as JsonArray
        ?? throw new IntakeException(502, "Pleasanterの取得応答を確認できませんでした。");

    private static async Task<PleasanterResponse> PostAsync(PleasanterApiClient client, long id, string operation, JsonObject? body,
        CancellationToken cancellationToken)
    {
        var response = await client.PostJsonAsync($"api/items/{id}/{operation}", body, cancellationToken);
        if (response.IsSuccess && response.ApplicationStatusCode is null or 200)
        {
            return response;
        }
        if (response.ErrorKind == PleasanterErrorKind.Unauthorized || response.ApplicationStatusCode is 401 or 403)
        {
            throw new IntakeException(403, "PleasanterのAPIキーと権限を確認してください。");
        }
        if (response.ErrorKind is PleasanterErrorKind.Transient or PleasanterErrorKind.Unknown || response.StatusCode >= 500)
        {
            throw new IntakeException(502, operation == "update"
                ? "保存結果が不明です。再送する前にPleasanterを確認してください。"
                : "Pleasanterの応答を確認できませんでした。");
        }
        throw new IntakeException(422, "Pleasanterが処理を受け付けませんでした。");
    }
}
