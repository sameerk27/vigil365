using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Azure.Core;
using M365SecurityDashboard.Api.Endpoints;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;

namespace M365SecurityDashboard.Api.Tests;

/// <summary>
/// A dashboard card built from a list Graph only partly returned says so. The note
/// rides on the section's response, beside any notes the section wrote itself.
/// </summary>
public sealed class GraphSectionPartialTests
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    private sealed class Pages(bool secondPageFails) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            if (request.RequestUri!.AbsolutePath.EndsWith("/page-2"))
                return Task.FromResult(secondPageFails
                    ? new HttpResponseMessage(HttpStatusCode.Forbidden) { Content = new StringContent("{}") }
                    : Json("""{"value":[{"id":"2"}]}"""));
            return Task.FromResult(Json("""{"value":[{"id":"1"}],"@odata.nextLink":"https://graph.test/v1.0/page-2"}"""));
        }

        private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    }

    private sealed class FixedToken : TokenCredential
    {
        public override AccessToken GetToken(TokenRequestContext c, CancellationToken ct) => new("token", DateTimeOffset.MaxValue);
        public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext c, CancellationToken ct) => new(GetToken(c, ct));
    }

    private static GraphApiClient Client(bool secondPageFails) => new(new HttpClient(new Pages(secondPageFails)),
        new GraphOptions { TenantId = "t", ClientId = "c", ClientSecret = "s", BaseUrl = "https://graph.test" }, new FixedToken(), new GraphMetrics());

    private static async Task<JsonObject> Run(GraphApiClient client, Func<GraphApiClient, Task<object>> body)
    {
        var result = await GraphSection.RunCoreAsync(NullLogger.Instance, _ => Task.FromResult(true), () => client,
            Web, new { total = 0 }, null, body, CancellationToken.None);
        return Assert.IsType<JsonObject>(Assert.IsAssignableFrom<IValueHttpResult>(result).Value);
    }

    [Fact]
    public async Task A_list_that_came_back_short_marks_the_card_partial_with_a_note()
    {
        var o = await Run(Client(secondPageFails: true), async g =>
            new { total = (await g.GetCollectionAsync("/v1.0/users", CancellationToken.None)).Count });

        Assert.Equal(1, (int)o["total"]!);
        Assert.True((bool)o["partial"]!);
        Assert.Equal([GraphSection.PartialNote], o["notes"]!.AsArray().Select(n => (string)n!));
        Assert.False(o.ContainsKey("error"));
    }

    [Fact]
    public async Task The_partial_note_is_added_to_the_sections_own_notes()
    {
        var o = await Run(Client(secondPageFails: true), async g =>
        {
            await g.GetCollectionAsync("/v1.0/users", CancellationToken.None);
            return new { total = 1, notes = new[] { "Members of Global Administrator could not be read." } };
        });

        Assert.Equal(["Members of Global Administrator could not be read.", GraphSection.PartialNote],
            o["notes"]!.AsArray().Select(n => (string)n!));
    }

    [Fact]
    public async Task A_complete_read_carries_no_partial_flag()
    {
        var o = await Run(Client(secondPageFails: false), async g =>
            new { total = (await g.GetCollectionAsync("/v1.0/users", CancellationToken.None)).Count });

        Assert.Equal(2, (int)o["total"]!);
        Assert.False(o.ContainsKey("partial"));
        Assert.False(o.ContainsKey("notes"));
    }
}
