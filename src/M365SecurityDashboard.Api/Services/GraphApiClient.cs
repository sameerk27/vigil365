using System.Net.Http.Headers;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using Azure.Core;
using Azure.Identity;
using M365SecurityDashboard.Api.Models;

namespace M365SecurityDashboard.Api.Services;

/// <summary>
/// Calls Graph as the current tenant. Credentials come from
/// <see cref="TenantGraphCredentials"/> and are resolved on first use, so the
/// same client type serves a single-tenant install (install-wide credentials)
/// and an MSP install (per-client credentials) with no caller changes.
/// </summary>
public sealed class GraphApiClient
{
    private readonly HttpClient _http;
    private readonly TenantGraphCredentials _credentials;
    private readonly GraphMetrics _metrics;
    private GraphOptions? _options;
    private TokenCredential? _credential;

    public GraphApiClient(HttpClient http, TenantGraphCredentials credentials, GraphMetrics metrics)
    {
        _http = http;
        _credentials = credentials;
        _metrics = metrics;
    }

    /// <summary>Tests: fixed options and token, no credential resolution. Not visible to DI.</summary>
    internal GraphApiClient(HttpClient http, GraphOptions options, TokenCredential credential, GraphMetrics metrics)
        : this(http, credentials: null!, metrics)
    {
        _options = options;
        _credential = credential;
    }

    /// <summary>A paged read. Complete is false when a later page failed and only the pages before it came back.</summary>
    public sealed record GraphCollection(IReadOnlyList<JsonElement> Items, bool Complete);

    private async Task<(GraphOptions Options, TokenCredential Credential)> EnsureAsync(CancellationToken ct)
    {
        if (_options is null || _credential is null)
        {
            var o = await _credentials.ResolveAsync(ct);
            if (!o.IsConfigured())
                throw new InvalidOperationException("Graph credentials are not configured for this tenant.");
            _credential = BuildCredential(o);
            _options = o;
        }
        return (_options, _credential);
    }

    /// <summary>
    /// Certificate auth is preferred when configured (no long-lived secret to
    /// store or rotate); the client secret remains the fallback so existing
    /// installs keep working during migration.
    /// </summary>
    public static TokenCredential BuildCredential(GraphOptions o)
    {
        var authOptions = new ClientSecretCredentialOptions();
        var certOptions = new ClientCertificateCredentialOptions();

        if (!string.IsNullOrWhiteSpace(o.LoginInstance))
        {
            try 
            {
                var uri = new Uri(o.LoginInstance);
                authOptions.AuthorityHost = uri;
                certOptions.AuthorityHost = uri;
            }
            catch { /* fallback to default if malformed */ }
        }

        if (o.HasCertificate())
            return new ClientCertificateCredential(o.TenantId, o.ClientId, LoadCertificate(o), certOptions);
        return new ClientSecretCredential(o.TenantId, o.ClientId, o.ClientSecret, authOptions);
    }

    public static X509Certificate2 LoadCertificate(GraphOptions o)
    {
        if (!string.IsNullOrWhiteSpace(o.CertificateThumbprint))
        {
            var thumb = o.CertificateThumbprint.Replace(" ", "").ToUpperInvariant();
            foreach (var location in new[] { StoreLocation.CurrentUser, StoreLocation.LocalMachine })
            {
                // A store that cannot be opened is skipped, not fatal. On Linux
                // (the Docker deployment) LocalMachine\My does not exist and
                // Open() throws CryptographicException — which otherwise escapes
                // as a cryptic error instead of the clear "not found" below, and
                // masks a certificate that IS present in the other store.
                try
                {
                    using var store = new X509Store(StoreName.My, location);
                    store.Open(OpenFlags.ReadOnly);
                    var match = store.Certificates.Find(X509FindType.FindByThumbprint, thumb, validOnly: false);
                    if (match.Count > 0) return match[0];
                }
                catch (Exception ex) when (ex is System.Security.Cryptography.CryptographicException
                                             or PlatformNotSupportedException
                                             or UnauthorizedAccessException)
                {
                    // store unavailable on this platform/host — try the next one
                }
            }
            throw new InvalidOperationException(
                $"Certificate with thumbprint '{thumb}' was not found in CurrentUser\\My or LocalMachine\\My.");
        }

        if (!File.Exists(o.CertificatePath))
            throw new InvalidOperationException($"Certificate file not found: '{o.CertificatePath}'.");
        // Client-credential sign-in needs the private key, so the file is a PKCS#12 (.pfx).
        return X509CertificateLoader.LoadPkcs12FromFile(o.CertificatePath,
            string.IsNullOrEmpty(o.CertificatePassword) ? null : o.CertificatePassword);
    }

    public async Task<IReadOnlyList<JsonElement>> GetCollectionAsync(string path, CancellationToken ct)
        => (await ReadCollectionAsync(path, ct)).Items;

    /// <summary>
    /// Every page of a collection. A failure on the first page throws; a failure
    /// on a later page keeps the pages already read and reports Complete = false,
    /// so a caller never mistakes a truncated read for the whole collection.
    /// </summary>
    public async Task<GraphCollection> ReadCollectionAsync(string path, CancellationToken ct)
    {
        var (options, credential) = await EnsureAsync(ct);
        var items = new List<JsonElement>();
        var next = path.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? path
            : $"{options.BaseUrl.TrimEnd('/')}/{path.TrimStart('/')}";

        var complete = true;
        var isFirstPage = true;
        var throttleRetries = 0;
        const int maxThrottleRetries = 3; // a persistently throttling tenant must fail, not hang forever
        while (!string.IsNullOrWhiteSpace(next))
        {
            string? nextForIteration = null;
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Get, next);
                request.Headers.TryAddWithoutValidation("User-Agent", "M365SecurityDashboard/1.0");
                var token = await credential.GetTokenAsync(new TokenRequestContext(new[] { $"{options.BaseUrl.TrimEnd('/')}/.default" }), ct);
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Token);

                _metrics.RecordRequest();
                using var response = await _http.SendAsync(request, ct);
                if (response.StatusCode == System.Net.HttpStatusCode.TooManyRequests)
                {
                    _metrics.RecordThrottle();
                    if (++throttleRetries > maxThrottleRetries)
                    {
                        if (!isFirstPage) { complete = false; break; } // keep the pages we already have
                        throw new HttpRequestException(
                            $"Graph throttled the request {maxThrottleRetries} times in a row (429). Try again later.",
                            null, response.StatusCode);
                    }
                    var retryAfter = response.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(15);
                    await Task.Delay(retryAfter, ct);
                    nextForIteration = next; // retry same URL
                }
                else if (!response.IsSuccessStatusCode)
                {
                    var body = await response.Content.ReadAsStringAsync(ct);
                    if (!isFirstPage) { complete = false; break; }
                    throw new HttpRequestException($"{(int)response.StatusCode} {response.StatusCode}: {body}", null, response.StatusCode);
                }
                else
                {
                    isFirstPage = false;
                    throttleRetries = 0; // budget is per page, not per collection
                    await using var stream = await response.Content.ReadAsStreamAsync(ct);
                    using var document = await JsonDocument.ParseAsync(stream, cancellationToken: ct);

                    if (document.RootElement.TryGetProperty("value", out var value) && value.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var item in value.EnumerateArray())
                            items.Add(item.Clone());
                    }
                    else
                    {
                        items.Add(document.RootElement.Clone());
                    }

                    nextForIteration = document.RootElement.TryGetProperty("@odata.nextLink", out var nextLink)
                        ? nextLink.GetString()
                        : null;
                }
            }
            catch when (!isFirstPage) { complete = false; break; } // pagination failure — return what we have
            next = nextForIteration;
        }

        return new GraphCollection(items, complete);
    }

    public async Task<IReadOnlyList<JsonElement>> GetSinglePageAsync(string path, CancellationToken ct, string? prefer = null)
    {
        var (options, credential) = await EnsureAsync(ct);
        var url = path.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? path
            : $"{options.BaseUrl.TrimEnd('/')}/{path.TrimStart('/')}";

        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.TryAddWithoutValidation("User-Agent", "M365SecurityDashboard/1.0");
        if (prefer is not null) request.Headers.TryAddWithoutValidation("Prefer", prefer);
        var token = await credential.GetTokenAsync(new TokenRequestContext(new[] { $"{options.BaseUrl.TrimEnd('/')}/.default" }), ct);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Token);

        _metrics.RecordRequest();
        using var response = await _http.SendAsync(request, ct);
        if (response.StatusCode == System.Net.HttpStatusCode.TooManyRequests) _metrics.RecordThrottle();
        if (!response.IsSuccessStatusCode)
        {
            var body = await response.Content.ReadAsStringAsync(ct);
            throw new HttpRequestException($"{(int)response.StatusCode} {response.StatusCode}: {body}", null, response.StatusCode);
        }

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using var document = await JsonDocument.ParseAsync(stream, cancellationToken: ct);

        var items = new List<JsonElement>();
        if (document.RootElement.TryGetProperty("value", out var value) && value.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in value.EnumerateArray())
                items.Add(item.Clone());
        }
        else
        {
            items.Add(document.RootElement.Clone());
        }
        return items;
    }

    /// <summary>
    /// The only Graph POST Vigil365 makes: starting a Purview audit search. It creates
    /// a search job and changes nothing in the tenant. Every other path is refused here,
    /// and a test fails if code anywhere else sends a POST, so "Vigil365 only reads your
    /// tenant" stays a property of the code, not a promise.
    /// </summary>
    public const string AuditLogQueriesPath = "/v1.0/security/auditLog/queries";

    public async Task<JsonElement> PostAsync(string path, object body, CancellationToken ct)
    {
        if (!string.Equals(path, AuditLogQueriesPath, StringComparison.Ordinal))
            throw new InvalidOperationException($"Vigil365 only reads from Microsoft Graph. A POST to '{path}' is not allowed.");

        var (options, credential) = await EnsureAsync(ct);
        var url = $"{options.BaseUrl.TrimEnd('/')}/{path.TrimStart('/')}";
        using var request = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(JsonSerializer.Serialize(body), System.Text.Encoding.UTF8, "application/json"),
        };
        request.Headers.TryAddWithoutValidation("User-Agent", "M365SecurityDashboard/1.0");
        var token = await credential.GetTokenAsync(new TokenRequestContext(new[] { $"{options.BaseUrl.TrimEnd('/')}/.default" }), ct);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Token);

        _metrics.RecordRequest();
        using var response = await _http.SendAsync(request, ct);
        if (response.StatusCode == System.Net.HttpStatusCode.TooManyRequests) _metrics.RecordThrottle();
        var text = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
            throw new HttpRequestException($"{(int)response.StatusCode} {response.StatusCode}: {text}", null, response.StatusCode);
        using var document = JsonDocument.Parse(string.IsNullOrWhiteSpace(text) ? "{}" : text);
        return document.RootElement.Clone();
    }
}
