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
        // Tests drive retries through a fake handler; a real 15-second wait per
        // retry would only slow them down. Retry tests set their own Delay.
        Delay = static (_, _) => Task.CompletedTask;
    }

    /// <summary>How many times one request is retried after 429, 503 or 504 before the failure is reported.</summary>
    internal const int MaxRetries = 3;

    /// <summary>
    /// The longest single wait between retries. Graph can answer a throttled
    /// tenant with a Retry-After of several minutes; a collection cycle that
    /// sleeps that long holds up every other source, so it gives up instead and
    /// the next cycle tries again.
    /// </summary>
    internal static readonly TimeSpan MaxRetryDelay = TimeSpan.FromSeconds(120);

    internal Func<TimeSpan, CancellationToken, Task> Delay { get; set; } = Task.Delay;
    internal TimeProvider Time { get; set; } = TimeProvider.System;

    private readonly List<string> _incompleteReads = [];

    /// <summary>
    /// Paths whose paged read came back incomplete on this instance. The client is
    /// transient, so for a dashboard section this is "did any of my lists come back
    /// short", which GraphSection turns into a note on the card. Callers that read a
    /// GraphCollection themselves still decide for themselves what a short read means.
    /// </summary>
    public IReadOnlyList<string> IncompleteReads => _incompleteReads;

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

    /// <summary>
    /// Every page, as a plain list. A short read is still recorded in
    /// <see cref="IncompleteReads"/>, which GraphSection reports on the card; code that
    /// is not inside a GraphSection must use <see cref="ReadCollectionAsync"/> and
    /// decide what an incomplete read means for it.
    /// </summary>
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
        var next = ResolveUrl(options, path);
        var graphHost = new Uri(options.BaseUrl).Host;

        var complete = true;
        var isFirstPage = true;
        while (!string.IsNullOrWhiteSpace(next))
        {
            string? nextForIteration = null;
            try
            {
                using var response = await SendGetAsync(next, options, credential, prefer: null, ct);
                if (!response.IsSuccessStatusCode)
                {
                    if (!isFirstPage) { complete = false; break; } // keep the pages we already have
                    throw await FailureAsync(response, ct);
                }

                isFirstPage = false;
                await using var stream = await response.Content.ReadAsStreamAsync(ct);
                using var document = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
                AddItems(document, items);

                nextForIteration = document.RootElement.TryGetProperty("@odata.nextLink", out var nextLink)
                    ? nextLink.GetString()
                    : null;
                // The next page link comes from the response body. Following it to
                // any other host would send this tenant's Graph token there, so a
                // link that leaves Graph ends the read as incomplete instead.
                if (nextForIteration is not null
                    && (!Uri.TryCreate(nextForIteration, UriKind.Absolute, out var nextUri)
                        || nextUri.Scheme != Uri.UriSchemeHttps
                        || !string.Equals(nextUri.Host, graphHost, StringComparison.OrdinalIgnoreCase)))
                {
                    complete = false;
                    break;
                }
            }
            // A later page failing keeps what was read, but a cancelled cycle is
            // not a short read: the caller asked to stop, so it must hear that.
            catch (Exception ex) when (!isFirstPage && !(ex is OperationCanceledException && ct.IsCancellationRequested))
            {
                complete = false;
                break;
            }
            next = nextForIteration;
        }

        if (!complete) _incompleteReads.Add(path);
        return new GraphCollection(items, complete);
    }

    public async Task<IReadOnlyList<JsonElement>> GetSinglePageAsync(string path, CancellationToken ct, string? prefer = null)
    {
        var (options, credential) = await EnsureAsync(ct);
        using var response = await SendGetAsync(ResolveUrl(options, path), options, credential, prefer, ct);
        if (!response.IsSuccessStatusCode) throw await FailureAsync(response, ct);

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using var document = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        var items = new List<JsonElement>();
        AddItems(document, items);
        return items;
    }

    private static string ResolveUrl(GraphOptions options, string path)
        => path.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? path
            : $"{options.BaseUrl.TrimEnd('/')}/{path.TrimStart('/')}";

    private static void AddItems(JsonDocument document, List<JsonElement> items)
    {
        if (document.RootElement.TryGetProperty("value", out var value) && value.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in value.EnumerateArray())
                items.Add(item.Clone());
        }
        else
        {
            items.Add(document.RootElement.Clone());
        }
    }

    private static async Task<HttpRequestException> FailureAsync(HttpResponseMessage response, CancellationToken ct)
    {
        if (response.StatusCode == System.Net.HttpStatusCode.TooManyRequests)
            return new HttpRequestException(
                $"Graph throttled the request {MaxRetries + 1} times in a row (429). Try again later.",
                null, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync(ct);
        return new HttpRequestException($"{(int)response.StatusCode} {response.StatusCode}: {body}", null, response.StatusCode);
    }

    /// <summary>
    /// One GET, retried on 429 (throttled) and on 503/504, which Graph returns
    /// for brief service trouble. Returns the final response, which the caller
    /// checks; only GETs come through here, because they are safe to repeat.
    /// </summary>
    private async Task<HttpResponseMessage> SendGetAsync(
        string url, GraphOptions options, TokenCredential credential, string? prefer, CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.TryAddWithoutValidation("User-Agent", "M365SecurityDashboard/1.0");
            if (prefer is not null) request.Headers.TryAddWithoutValidation("Prefer", prefer);
            var token = await credential.GetTokenAsync(new TokenRequestContext(new[] { $"{options.BaseUrl.TrimEnd('/')}/.default" }), ct);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Token);

            _metrics.RecordRequest();
            var response = await _http.SendAsync(request, ct);
            if (!IsRetryable(response.StatusCode)) return response;
            if (response.StatusCode == System.Net.HttpStatusCode.TooManyRequests) _metrics.RecordThrottle();
            if (attempt >= MaxRetries) return response;

            var wait = RetryDelay(response.Headers.RetryAfter, response.StatusCode, attempt, Time.GetUtcNow());
            response.Dispose();
            await Delay(wait, ct);
        }
    }

    internal static bool IsRetryable(System.Net.HttpStatusCode status)
        => status is System.Net.HttpStatusCode.TooManyRequests
            or System.Net.HttpStatusCode.ServiceUnavailable
            or System.Net.HttpStatusCode.GatewayTimeout;

    /// <summary>
    /// Retry-After may be a number of seconds or an HTTP date; both are honoured.
    /// Without one, a 429 waits 15 seconds and a 503/504 backs off 2, 4, 8 seconds.
    /// Never negative and never longer than <see cref="MaxRetryDelay"/>.
    /// </summary>
    internal static TimeSpan RetryDelay(RetryConditionHeaderValue? retryAfter, System.Net.HttpStatusCode status, int attempt, DateTimeOffset now)
    {
        TimeSpan wait;
        if (retryAfter?.Delta is { } delta) wait = delta;
        else if (retryAfter?.Date is { } date) wait = date - now;
        else wait = status == System.Net.HttpStatusCode.TooManyRequests
            ? TimeSpan.FromSeconds(15)
            : TimeSpan.FromSeconds(Math.Pow(2, attempt + 1));
        if (wait < TimeSpan.Zero) return TimeSpan.Zero;
        return wait > MaxRetryDelay ? MaxRetryDelay : wait;
    }

    /// <summary>
    /// The only Graph POST Vigil365 makes: starting a Purview audit search. It creates
    /// a search job and changes nothing in the tenant. Every other path is refused here,
    /// and a test fails if code anywhere else sends a POST, so "Vigil365 only reads your
    /// tenant" stays a property of the code, not a promise.
    ///
    /// Not retried here: a 504 can arrive after Graph has already created the
    /// search, so a retry could start a second one. The collector tries again on
    /// its next cycle instead.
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
