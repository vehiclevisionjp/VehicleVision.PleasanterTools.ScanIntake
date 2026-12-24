using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;

namespace VehicleVision.PleasanterTools.ScanIntake.Web;

internal static partial class SdkBlobAssets
{
    public static async Task<IReadOnlyDictionary<string, byte[]>> LoadAsync(
        string baseUrl, string expectedHashes, IEnumerable<string> fileNames)
    {
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var storage) || storage.Scheme != "https" ||
            !storage.IdnHost.EndsWith(".blob.core.windows.net", StringComparison.OrdinalIgnoreCase) ||
            !storage.IsDefaultPort || storage.UserInfo.Length > 0 || storage.Query.Length > 0 ||
            storage.Fragment.Length > 0 || !storage.AbsolutePath.EndsWith('/') || storage.AbsolutePath == "/")
        {
            throw new InvalidOperationException("SDKの配布元にAzure BlobのHTTPSパスを指定してください。");
        }

        var endpointText = Environment.GetEnvironmentVariable("IDENTITY_ENDPOINT");
        var identityHeader = Environment.GetEnvironmentVariable("IDENTITY_HEADER");
        if (!Uri.TryCreate(endpointText, UriKind.Absolute, out var endpoint) ||
            !endpoint.IsLoopback || endpoint.Scheme != "http" || string.IsNullOrWhiteSpace(identityHeader))
        {
            throw new InvalidOperationException("SDKの取得にはApp ServiceのマネージドIDが必要です。");
        }
        var files = fileNames.ToArray();
        var hashes = JsonSerializer.Deserialize<Dictionary<string, string>>(expectedHashes);
        if (hashes is null || hashes.Count != files.Length ||
            files.Any(file => !hashes.TryGetValue(file, out var hash) ||
                hash is null || hash.Length != 64 || !hash.All(Uri.IsHexDigit)))
        {
            throw new InvalidOperationException("SDKのファイルごとのSHA-256を設定してください。");
        }

        using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false })
        {
            Timeout = TimeSpan.FromSeconds(15)
        };
        var tokenUri = new UriBuilder(endpoint)
        {
            Query = "api-version=2019-08-01&resource=https%3A%2F%2Fstorage.azure.com%2F"
        }.Uri;
        using var tokenRequest = new HttpRequestMessage(HttpMethod.Get, tokenUri);
        tokenRequest.Headers.Add("X-IDENTITY-HEADER", identityHeader);
        using var tokenResponse = await http.SendAsync(tokenRequest);
        tokenResponse.EnsureSuccessStatusCode();
        using var identity = JsonDocument.Parse(await tokenResponse.Content.ReadAsStreamAsync());
        var token = identity.RootElement.GetProperty("access_token").GetString();

        var assets = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        foreach (var file in files)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(storage, file));
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            request.Headers.Add("x-ms-version", "2023-11-03");
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead);
            response.EnsureSuccessStatusCode();
            if (response.Content.Headers.ContentLength is not (> 0 and <= 1024 * 1024))
            {
                throw new InvalidOperationException("SDKファイルのサイズが無効です。");
            }
            using var copyTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            var bytes = await response.Content.ReadAsByteArrayAsync(copyTimeout.Token);
            if (!Convert.ToHexString(SHA256.HashData(bytes)).Equals(hashes[file], StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("SDKファイルのSHA-256が設定と一致しません。");
            }
            assets.Add(file, bytes);
        }
        return assets;
    }
}
