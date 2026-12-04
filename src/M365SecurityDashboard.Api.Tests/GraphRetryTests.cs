using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Azure.Core;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;

namespace M365SecurityDashboard.Api.Tests;

/// <summary>
/// How GraphApiClient rides out throttling and brief service trouble, where it
/// gives up, and that a page link from a response body can never take the
/// tenant's token to another host.
/// </summary>
public sealed class GraphRetryTests
{
    private const string Base = "https://graph.test";

    private sealed class Script(params Func<HttpRequestMessage, HttpResponseMessage>[] steps) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            Requests.Add(request);
            var step = steps[Math.Min(Requests.Count - 1, steps.Length - 1)];
            return Task.FromResult(step(request));
        }
    }

    private sealed class FixedToken : TokenCredential
    {
        public override AccessToken GetToken(TokenRequestContext c, CancellationToken ct) => new("token", DateTimeOffset.MaxValue);
        public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext c, CancellationToken ct) => new(GetToken(c, ct));
    }

    private static HttpResponseMessage Page(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    private static HttpResponseMessage Status(HttpStatusCode code, RetryConditionHeaderValue? retryAfter = null)
    {
        var r = new HttpResponseMessage(code) { Content = new StringContent("{}") };
        r.Headers.RetryAfter = retryAfter;
        return r;
    }

    private static (GraphApiClient Client, List<TimeSpan> Waits, GraphMetrics Metrics) Client(HttpMessageHandler handler)
    {
        var options = new GraphOptions { TenantId = "t", ClientId = "c", ClientSecret = "s", BaseUrl = Base };
        var metrics = new GraphMetrics();
        var waits = new List<TimeSpan>();
        var client = new GraphApiClient(new HttpClient(handler), options, new FixedToken(), metrics)
        {
            Delay = (wait, _) => { waits.Add(wait); return Task.CompletedTask; },
        };
        return (client, waits, metrics);
    }

    [Theory]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.GatewayTimeout)]
    public async Task A_transient_failure_is_retried_then_succeeds(HttpStatusCode transient)
    {
        var graph = new Script(_ => Status(transient), _ => Page("""{"value":[{"id":"1"}]}"""));
        var (client, waits, _) = Client(graph);

        var read = await client.ReadCollectionAsync("/v1.0/users", CancellationToken.None);

        Assert.True(read.Complete);
        Assert.Single(read.Items);
        Assert.Equal(2, graph.Requests.Count);
        Assert.Single(waits);
    }

    [Fact]
    public async Task Single_page_reads_are_retried_too()
    {
        var graph = new Script(_ => Status(HttpStatusCode.ServiceUnavailable), _ => Page("""{"id":"org"}"""));
        var (client, _, _) = Client(graph);

        var items = await client.GetSinglePageAsync("/v1.0/organization", CancellationToken.None);

        Assert.Single(items);
        Assert.Equal(2, graph.Requests.Count);
    }

    [Fact]
    public async Task Retry_After_in_seconds_is_honoured()
    {
        var graph = new Script(_ => Status(HttpStatusCode.TooManyRequests, new RetryConditionHeaderValue(TimeSpan.FromSeconds(7))), _ => Page("""{"value":[]}"""));
        var (client, waits, metrics) = Client(graph);

        await client.ReadCollectionAsync("/v1.0/users", CancellationToken.None);

        Assert.Equal([TimeSpan.FromSeconds(7)], waits);
    }

    [Fact]
    public void Retry_After_as_a_date_waits_until_that_time()
    {
        var now = new DateTimeOffset(2026, 12, 4, 10, 0, 0, TimeSpan.Zero);
        var wait = GraphApiClient.RetryDelay(new RetryConditionHeaderValue(now.AddSeconds(30)), HttpStatusCode.TooManyRequests, 0, now);
        Assert.Equal(TimeSpan.FromSeconds(30), wait);
    }

    [Fact]
    public void A_date_already_passed_retries_at_once()
    {
        var now = new DateTimeOffset(2026, 12, 4, 10, 0, 0, TimeSpan.Zero);
        Assert.Equal(TimeSpan.Zero, GraphApiClient.RetryDelay(new RetryConditionHeaderValue(now.AddSeconds(-5)), HttpStatusCode.TooManyRequests, 0, now));
    }

    [Fact]
    public void A_very_long_Retry_After_is_capped()
    {
        var wait = GraphApiClient.RetryDelay(new RetryConditionHeaderValue(TimeSpan.FromMinutes(30)), HttpStatusCode.TooManyRequests, 0, DateTimeOffset.UtcNow);
        Assert.Equal(GraphApiClient.MaxRetryDelay, wait);
    }

    [Fact]
    public void Without_Retry_After_a_503_backs_off()
    {
        var now = DateTimeOffset.UtcNow;
        Assert.Equal(TimeSpan.FromSeconds(2), GraphApiClient.RetryDelay(null, HttpStatusCode.ServiceUnavailable, 0, now));
        Assert.Equal(TimeSpan.FromSeconds(8), GraphApiClient.RetryDelay(null, HttpStatusCode.ServiceUnavailable, 2, now));
        Assert.Equal(TimeSpan.FromSeconds(15), GraphApiClient.RetryDelay(null, HttpStatusCode.TooManyRequests, 0, now));
    }

    [Fact]
    public async Task A_persistent_throttle_on_the_first_page_fails_after_the_retry_budget()
    {
        var graph = new Script(_ => Status(HttpStatusCode.TooManyRequests));
        var (client, waits, metrics) = Client(graph);

        var ex = await Assert.ThrowsAsync<HttpRequestException>(() => client.ReadCollectionAsync("/v1.0/users", CancellationToken.None));

        Assert.Equal(HttpStatusCode.TooManyRequests, ex.StatusCode);
        Assert.Contains("throttled", ex.Message);
        Assert.Equal(GraphApiClient.MaxRetries + 1, graph.Requests.Count);
        Assert.Equal(GraphApiClient.MaxRetries, waits.Count);
    }

    [Fact]
    public async Task A_later_page_that_keeps_failing_returns_what_was_read_as_incomplete()
    {
        var graph = new Script(
            _ => Page($$"""{"value":[{"id":"1"}],"@odata.nextLink":"{{Base}}/v1.0/users?$skiptoken=2"}"""),
            _ => Status(HttpStatusCode.ServiceUnavailable));
        var (client, _, _) = Client(graph);

        var read = await client.ReadCollectionAsync("/v1.0/users", CancellationToken.None);

        Assert.False(read.Complete);
        Assert.Single(read.Items);
    }

    [Fact]
    public async Task A_non_transient_error_is_not_retried()
    {
        var graph = new Script(_ => Status(HttpStatusCode.Forbidden));
        var (client, waits, _) = Client(graph);

        await Assert.ThrowsAsync<HttpRequestException>(() => client.ReadCollectionAsync("/v1.0/users", CancellationToken.None));

        Assert.Single(graph.Requests);
        Assert.Empty(waits);
    }

    [Theory]
    [InlineData("https://attacker.example/v1.0/users?$skiptoken=2")]
    [InlineData("http://graph.test/v1.0/users?$skiptoken=2")]     // same host, but the token would go in clear text
    [InlineData("not a url")]
    public async Task A_next_page_link_that_leaves_Graph_is_not_followed(string nextLink)
    {
        var graph = new Script(
            _ => Page($$"""{"value":[{"id":"1"}],"@odata.nextLink":"{{nextLink}}"}"""),
            _ => Page("""{"value":[{"id":"2"}]}"""));
        var (client, _, _) = Client(graph);

        var read = await client.ReadCollectionAsync("/v1.0/users", CancellationToken.None);

        Assert.Single(graph.Requests);
        Assert.False(read.Complete);
        Assert.Single(read.Items);
    }

    [Fact]
    public async Task A_next_page_link_on_Graph_is_followed()
    {
        var graph = new Script(
            _ => Page($$"""{"value":[{"id":"1"}],"@odata.nextLink":"https://GRAPH.test/v1.0/users?$skiptoken=2"}"""),
            _ => Page("""{"value":[{"id":"2"}]}"""));
        var (client, _, _) = Client(graph);

        var read = await client.ReadCollectionAsync("/v1.0/users", CancellationToken.None);

        Assert.True(read.Complete);
        Assert.Equal(2, read.Items.Count);
    }

    [Fact]
    public async Task Cancelling_during_a_later_page_is_reported_not_returned_as_a_short_read()
    {
        using var cts = new CancellationTokenSource();
        var graph = new Script(
            _ => Page($$"""{"value":[{"id":"1"}],"@odata.nextLink":"{{Base}}/v1.0/users?$skiptoken=2"}"""),
            _ => { cts.Cancel(); throw new OperationCanceledException(cts.Token); });
        var (client, _, _) = Client(graph);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => client.ReadCollectionAsync("/v1.0/users", cts.Token));
    }
}
