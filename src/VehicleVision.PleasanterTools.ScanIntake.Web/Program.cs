using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.AspNetCore.WebUtilities;
using VehicleVision.PleasanterTools.ScanIntake.Core;
using VehicleVision.PleasanterTools.ScanIntake.Web;
using VehicleVision.PleasanterTools.SessionLink;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 21 * 1024 * 1024);
var config = builder.Configuration;
var baseUrl = Required("VVPT_PLEASANTER_BASE_URL").TrimEnd('/');
var url = new Uri(Required("SCANINTAKE_PUBLIC_ORIGIN"), UriKind.Absolute);
if (url.AbsolutePath != "/" || url.UserInfo.Length > 0 || url.Query.Length > 0 || url.Fragment.Length > 0 ||
    (url.Scheme != "https" && (url.Scheme != "http" || !url.IsLoopback)))
{
    throw new InvalidOperationException("SCANINTAKE_PUBLIC_ORIGINにはHTTPSのオリジンを指定してください。");
}
var origin = url.GetLeftPart(UriPartial.Authority);
var pathBase = config["SCANINTAKE_PATH_BASE"] ?? "";
if (pathBase.Length > 0 && !System.Text.RegularExpressions.Regex.IsMatch(pathBase, "^(/[a-zA-Z0-9_-]+)+$"))
{
    throw new InvalidOperationException("SCANINTAKE_PATH_BASEが無効です。");
}
var settingsJson = config["SCANINTAKE_SETTINGS_JSON"] ?? File.ReadAllText(Required("SCANINTAKE_SETTINGS"));
var settings = JsonSerializer.Deserialize<IntakeSettings>(settingsJson, JsonSerializerOptions.Web)
    ?? throw new InvalidOperationException("対象サイトを設定してください。");
IntakeSettings.Validate(settings.Targets);

var authMode = config["SCANINTAKE_AUTH"] ?? "basic";
string? localKey = null;
byte[]? basicHash = null;
Dictionary<Guid, string> keys = [];
Dictionary<string, string> sessionKeys = new(StringComparer.OrdinalIgnoreCase);
var tenantId = 0;
string? signInUrl = null;
if (authMode == "basic")
{
    var password = Required("SCANINTAKE_PASSWORD");
    if (password.Length < 16)
    {
        throw new InvalidOperationException("SCANINTAKE_PASSWORDには16文字以上の値を指定してください。");
    }
    localKey = Required("VVPT_PLEASANTER_API_KEY");
    basicHash = HashHeader("Basic " + Convert.ToBase64String(Encoding.UTF8.GetBytes("intake:" + password)));
}
else if (authMode == "appservice" && !string.IsNullOrEmpty(config["WEBSITE_SITE_NAME"]) && url.Scheme == "https")
{
    keys = JsonSerializer.Deserialize<Dictionary<Guid, string>>(Required("SCANINTAKE_USER_KEYS_JSON")) ?? [];
    if (keys.Count == 0 || keys.Values.Any(string.IsNullOrWhiteSpace))
    {
        throw new InvalidOperationException("EntraユーザーとPleasanter APIキーの対応を設定してください。");
    }
}
else if (authMode == "sessionlink" && url.Scheme == "https" && pathBase.Length > 0)
{
    var cookieOrigin = new Uri(baseUrl, UriKind.Absolute);
    if (cookieOrigin.GetLeftPart(UriPartial.Authority) != origin || cookieOrigin.UserInfo.Length > 0 ||
        cookieOrigin.Query.Length > 0 || cookieOrigin.Fragment.Length > 0 ||
        !int.TryParse(Required("SCANINTAKE_SESSIONLINK_TENANT_ID"), out tenantId) || tenantId <= 0)
    {
        throw new InvalidOperationException("SessionLinkには同じHTTPSオリジンと有効なPleasanterテナントIDを指定してください。");
    }
    signInUrl = new Uri(baseUrl + "/users/login").AbsoluteUri;
    var configuredKeys = JsonSerializer.Deserialize<Dictionary<string, string>>(Required("SCANINTAKE_SESSIONLINK_KEYS_JSON"));
    if (configuredKeys is not { Count: > 0 } || configuredKeys.Any(pair =>
        string.IsNullOrWhiteSpace(pair.Key) || string.IsNullOrWhiteSpace(pair.Value)))
    {
        throw new InvalidOperationException("PleasanterログインIDとAPIキーの対応を設定してください。");
    }
    sessionKeys = new(configuredKeys, StringComparer.OrdinalIgnoreCase);
    builder.Services.AddSingleton(_ => new PleasanterSsoClient(new PleasanterSsoOptions
    {
        BaseUrl = new Uri(baseUrl + "/"),
        StrictVerification = true
    }));
}
else
{
    throw new InvalidOperationException("SCANINTAKE_AUTHまたはApp Serviceの実行環境を確認してください。");
}

var sdkRoot = config["SCANINTAKE_SDK_DIR"];
var sdkFiles = new Dictionary<string, string>(StringComparer.Ordinal)
{
    ["jquery.js"] = "Scripts/jquery-3.6.0.min.js",
    ["scansnap.js"] = "Resources/scansnap.websdk.js"
};
var webRoot = Path.GetFullPath(builder.Environment.WebRootPath);
var adminRoot = Path.Combine(builder.Environment.ContentRootPath, "Admin");
var profiles = new IntakeProfiles(settings.Targets, config["SCANINTAKE_PROFILES_FILE"], webRoot);
var launchPolicy = JsonSerializer.Deserialize<LaunchPolicy>(config["SCANINTAKE_LAUNCH_POLICY_JSON"] ?? "null", JsonSerializerOptions.Web)
    ?? LaunchPolicy.Default;
if (!launchPolicy.IsValid)
{
    throw new InvalidOperationException("起動方法・上書き項目・保存方法の設定を確認してください。");
}
var profileAdmins = new HashSet<string>(JsonSerializer.Deserialize<string[]>(config["SCANINTAKE_PROFILE_ADMINS"] ?? "[]") ?? [],
    StringComparer.OrdinalIgnoreCase);
var formOrigins = JsonSerializer.Deserialize<string[]>(config["SCANINTAKE_FORM_ORIGINS"] ?? "[]") ?? [];
if (formOrigins.Any(value => !Uri.TryCreate(value, UriKind.Absolute, out var formOrigin) ||
    formOrigin.Scheme != "https" || formOrigin.UserInfo.Length > 0 || formOrigin.GetLeftPart(UriPartial.Authority) != value))
{
    throw new InvalidOperationException("フォーム連携にはPleasanterのHTTPSオリジンを指定してください。");
}
var formOnlyEnabled = config.GetValue<bool>("SCANINTAKE_FORM_ONLY_ENABLED");
if (formOnlyEnabled && (authMode != "sessionlink" || !formOrigins.Contains(origin, StringComparer.Ordinal) ||
    !launchPolicy.SaveModes.Contains("form")))
{
    throw new InvalidOperationException("フォーム専用モードには同一オリジンのSessionLinkとフォーム連携を設定してください。");
}
var formOnlyAssets = new HashSet<string>(StringComparer.Ordinal)
{
    "/api/form-access", "/app.mjs", "/request.mjs", "/style.css", "/scan.mjs", "/pleasanter.mjs",
    "/pleasanter-dialog.mjs", "/pleasanter-dialog.css", "/scan-details.mjs", "/form-launcher.mjs", "/vendor/jquery.js", "/vendor/scansnap.js"
};
if (!string.IsNullOrEmpty(sdkRoot))
{
    sdkRoot = Path.GetFullPath(sdkRoot);
    var relative = Path.GetRelativePath(webRoot, sdkRoot);
    if (!Path.IsPathRooted(relative) && relative != ".." && !relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal))
    {
        throw new InvalidOperationException("ScanSnap SDKは公開用ディレクトリの外に置いてください。");
    }
    if (sdkFiles.Values.Any(file => !File.Exists(Path.Combine(sdkRoot, file))))
    {
        throw new InvalidOperationException("ScanSnap Web SDKのランタイムファイルが不足しています。");
    }
}
IReadOnlyDictionary<string, byte[]>? sdkBlob = null;
if (config["SCANINTAKE_SDK_BLOB_URL"] is { Length: > 0 } blobUrl)
{
    if (!string.IsNullOrEmpty(sdkRoot) || string.IsNullOrEmpty(config["WEBSITE_SITE_NAME"]) || authMode == "basic")
    {
        throw new InvalidOperationException("BlobのSDK配信はApp Serviceで利用し、SDKディレクトリの設定を外してください。");
    }
    sdkBlob = await SdkBlobAssets.LoadAsync(blobUrl, Required("SCANINTAKE_SDK_BLOB_HASHES_JSON"), sdkFiles.Keys);
}
var assetNames = new[] { "index.html", "app.mjs", "scan.mjs", "style.css" };
var assetProof = assetNames.ToDictionary(name => name,
    name => Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Path.Combine(webRoot, name)))));
builder.Services.AddSingleton<PleasanterClientFactory>();

var app = builder.Build();
app.Use(async (context, next) =>
{
    var response = context.Response;
    response.Headers.CacheControl = "no-store";
    response.Headers["Referrer-Policy"] = "same-origin";
    response.Headers.XContentTypeOptions = "nosniff";
    response.Headers.ContentSecurityPolicy = "default-src 'self'; connect-src 'self' http://localhost:* https://localhost:*; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";

    if (HttpMethods.IsGet(context.Request.Method) &&
        (context.Request.Path == "/healthz" || context.Request.Path == pathBase + "/healthz"))
    {
        await response.WriteAsJsonAsync(new { status = "ok" });
        return;
    }
    if (HttpMethods.IsGet(context.Request.Method) &&
        (context.Request.Path == "/ready" || context.Request.Path == pathBase + "/ready"))
    {
        await response.WriteAsJsonAsync(new { status = "ready", assets = assetProof });
        return;
    }

    if (pathBase.Length > 0 && !context.Request.Path.StartsWithSegments(pathBase, StringComparison.Ordinal))
    {
        response.StatusCode = 404;
        return;
    }
    var apiKey = localKey;
    var principalId = "intake";
    if (basicHash is not null)
    {
        if (!CryptographicOperations.FixedTimeEquals(basicHash, HashHeader(context.Request.Headers.Authorization.ToString())))
        {
            response.Headers.WWWAuthenticate = "Basic realm=\"PleasanterTools Scan Intake\"";
            response.StatusCode = 401;
            return;
        }
    }
    else if (signInUrl is not null)
    {
        var verifier = context.RequestServices.GetRequiredService<PleasanterSsoClient>();
        var session = await verifier.VerifyAsync(context.Request.Headers.Cookie.OfType<string>(),
            cancellationToken: context.RequestAborted);
        var isAdminEntry = context.Request.Path == pathBase + "/admin" || context.Request.Path == pathBase + "/admin/";
        var isIntakeEntry = context.Request.Path == pathBase || context.Request.Path == pathBase + "/";
        if (session.Status == SessionCheck.NotLoggedIn && HttpMethods.IsGet(context.Request.Method) && (isAdminEntry || isIntakeEntry))
        {
            var query = context.Request.QueryString.ToString();
            var returnUrl = isAdminEntry ? pathBase + "/admin/" : pathBase + "/" + (query.Length <= 2048 ? query : "");
            response.Redirect(QueryHelpers.AddQueryString(signInUrl, "ReturnUrl", returnUrl));
            return;
        }
        var relativePath = context.Request.Path.Value![pathBase.Length..];
        var formOnlyRequest = formOnlyEnabled && HttpMethods.IsGet(context.Request.Method) &&
            (formOnlyAssets.Contains(relativePath) || (relativePath == "/" && context.Request.Query["mode"] == "form" &&
                context.Request.Query["formOnly"] == "1" && context.Request.Query["formOrigin"] == origin));
        if (session.Status != SessionCheck.Verified || session.TenantId != tenantId ||
            (!sessionKeys.TryGetValue(session.LoginId, out apiKey) && !formOnlyRequest))
        {
            response.StatusCode = session.Status switch
            {
                SessionCheck.NotLoggedIn => 401,
                SessionCheck.Failed => 502,
                _ => 403
            };
            if (session.Status is SessionCheck.ApiUnavailable or SessionCheck.Failed)
            {
                app.Logger.LogWarning("Pleasanterの本人確認に失敗しました。状態 {Status}、理由 {Reason}",
                    session.Status, session.FailureReason);
            }
            await response.WriteAsJsonAsync(new { error = response.StatusCode switch
            {
                401 => "vHubにログインしてから、この画面を開き直してください。",
                502 => "vHubのログインを確認できませんでした。しばらく待ってから開き直してください。",
                _ => "このvHubアカウントではScan Intakeを利用できません。"
            } });
            return;
        }
        principalId = session.LoginId;
    }
    else if (!Guid.TryParse(context.Request.Headers["X-MS-CLIENT-PRINCIPAL-ID"], out var user) ||
        !keys.TryGetValue(user, out apiKey))
    {
        response.StatusCode = 403;
        return;
    }
    else
    {
        principalId = user.ToString("D");
    }

    if (pathBase.Length > 0 && HttpMethods.IsGet(context.Request.Method) && context.Request.Path == pathBase)
    {
        response.Redirect(pathBase + "/");
        return;
    }

    if (HttpMethods.IsPost(context.Request.Method) &&
        (!string.Equals(context.Request.Headers.Origin, origin, StringComparison.Ordinal) || !context.Request.HasJsonContentType()))
    {
        response.StatusCode = 403;
        await response.WriteAsJsonAsync(new { error = "このページから操作してください。" });
        return;
    }

    context.Items["IntakeApiKey"] = apiKey;
    context.Items["ProfileAdmin"] = apiKey is not null && profiles.CanWrite && profileAdmins.Contains(principalId);
    try
    {
        await next(context);
    }
    catch (IntakeException error)
    {
        response.StatusCode = error.Status;
        await response.WriteAsJsonAsync(new { error = error.Message });
    }
    catch (BadHttpRequestException error)
    {
        response.StatusCode = error.StatusCode;
        await response.WriteAsJsonAsync(new { error = "リクエストの形式またはファイルの容量を確認してください。" });
    }
});

if (pathBase.Length > 0)
{
    app.UsePathBase(pathBase);
}
var contentTypes = new FileExtensionContentTypeProvider();
contentTypes.Mappings[".mjs"] = "text/javascript";
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = contentTypes });
app.UseRouting();
var readMethods = new[] { HttpMethods.Get, HttpMethods.Head };
app.MapMethods("/admin", readMethods, (HttpContext context) =>
{
    RequireProfileAdmin(context);
    return string.Equals(context.Request.Path.Value, "/admin/", StringComparison.Ordinal)
        ? Results.File(Path.Combine(adminRoot, "index.html"), "text/html; charset=utf-8")
        : Results.Redirect(context.Request.PathBase + "/admin/");
});
var adminAssets = new HashSet<string>(StringComparer.Ordinal)
{
    "profiles.mjs", "admin.css", "colors-explicit.css", "app-base.css",
    "app-ui.css", "app-layout.css", "app-dialog-actions.css", "app-theme-init.js", "app-theme.js"
};
app.MapMethods("/admin/{file}", readMethods, (string file, HttpContext context) =>
{
    RequireProfileAdmin(context);
    return adminAssets.Contains(file) && contentTypes.TryGetContentType(file, out var type)
        ? Results.File(Path.Combine(adminRoot, file), type)
        : Results.NotFound();
});
app.MapGet("/api/form-access", (HttpContext context) =>
{
    if (!formOnlyEnabled)
    {
        return Results.NotFound();
    }
    launchPolicy.RequireFormOnlyDetails(context.Request.Query);
    return Results.Json(new { origin, scanEnabled = sdkBlob is not null || !string.IsNullOrEmpty(sdkRoot) });
});
app.MapGet("/api/settings", async (HttpContext context, CancellationToken token) =>
{
    var book = await profiles.ReadAsync(token);
    if (context.Request.Query.Count > 0)
    {
        launchPolicy.RequireLaunch(context.Request.Query, book);
    }
    return Results.Json(new
    {
        targets = book.Profiles.Select(profile =>
        {
            var target = profiles.Describe(profile);
            return new { profile.Id, profile.Revision, profile.SiteId, profile.Label, target.Attachments, target.Fields,
                profile.Scan, overrides = launchPolicy.AllowedOverrides(profile) };
        }).ToArray(),
        parameterTargets = launchPolicy.Modes.Contains("parameters") ? profiles.Catalog : [],
        policy = launchPolicy,
        canManageProfiles = CanManageProfiles(context),
        formOrigins,
        scanEnabled = sdkBlob is not null || !string.IsNullOrEmpty(sdkRoot)
    });
});
app.MapGet("/api/profiles", async (HttpContext context, CancellationToken token) =>
{
    RequireProfileAdmin(context);
    return Results.Json(new { book = await profiles.ReadAsync(token), catalog = profiles.Catalog, overrides = launchPolicy.Overrides });
});
app.MapPost("/api/profiles", async (ProfileEdit input, HttpContext context, CancellationToken token) =>
{
    RequireProfileAdmin(context);
    return Results.Json(await profiles.SaveAsync(input, launchPolicy, token));
});
app.MapGet("/vendor/{file}", (string file) =>
{
    if (sdkBlob?.TryGetValue(file, out var content) == true)
    {
        return Results.File(content, "text/javascript; charset=utf-8");
    }
    return !string.IsNullOrEmpty(sdkRoot) && sdkFiles.TryGetValue(file, out var path)
        ? Results.File(Path.Combine(sdkRoot, path), "text/javascript; charset=utf-8") : Results.NotFound();
});
app.MapPost("/api/records", async (RecordQuery input, PleasanterClientFactory factory, HttpContext context, CancellationToken token) =>
{
    launchPolicy.RequireApi(input.LaunchMode, input.ProfileId);
    var target = await profiles.ResolveAsync(input.SiteId, input.ProfileId, input.ProfileRevision, input.LaunchMode, token);
    return await new ScanIntakeService(factory, baseUrl, new([target])).FindAsync(input, Key(context), token);
});
app.MapPost("/api/attach", async (IntakeRequest input, PleasanterClientFactory factory, HttpContext context, CancellationToken token) =>
{
    launchPolicy.RequireApi(input.LaunchMode, input.ProfileId);
    var target = await profiles.ResolveAsync(input.SiteId, input.ProfileId, input.ProfileRevision, input.LaunchMode, token);
    return await new ScanIntakeService(factory, baseUrl, new([target])).AttachAsync(input, Key(context), token);
});
app.Run();

string Required(string name) => config[name] is { } value && !string.IsNullOrWhiteSpace(value) ? value
    : throw new InvalidOperationException(name + "を設定してください。");
static string Key(HttpContext context) => (string)context.Items["IntakeApiKey"]!;
static bool CanManageProfiles(HttpContext context) => context.Items["ProfileAdmin"] is true;
static void RequireProfileAdmin(HttpContext context)
{
    if (!CanManageProfiles(context))
    {
        throw new IntakeException(403, "取り込み設定を編集する権限がありません。");
    }
}
static byte[] HashHeader(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));
