using System.Security.Claims;
using System.Text.Json;
using M365SecurityDashboard.Api.Endpoints;
using M365SecurityDashboard.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace M365SecurityDashboard.Api.Tests;

/// <summary>Saving the install-wide notification settings and a client's routing.</summary>
public sealed class NotificationSettingsEndpointTests
{
    private static readonly Guid Contoso = TestTenancy.TenantA;

    private static ClaimsPrincipal Admin() => new(new ClaimsIdentity(
        [new Claim(ClaimTypes.Email, "admin@msp.test"), new Claim(ClaimTypes.Role, AppRoles.Admin)], "test"));

    [Theory]
    [InlineData("weekly", "weekly")]
    [InlineData("Weekly", "weekly")]
    [InlineData("daily", "daily")]
    [InlineData("hourly", "daily")] // anything else is the default
    public async Task The_digest_frequency_is_saved_and_returned(string sent, string stored)
    {
        await using var h = new EndpointHarness(app => app.MapNotificationsEndpoints());

        var (put, _) = await h.SendAsync("PUT", "/api/notification-settings", Admin(), body: new { emailEnabled = true, emailDigest = true, digestFrequency = sent, digestHourUtc = 8 });
        var (get, body) = await h.SendAsync("GET", "/api/notification-settings", Admin());

        Assert.Equal(200, put);
        Assert.Equal(200, get);
        Assert.Equal(stored, JsonDocument.Parse(body).RootElement.GetProperty("digestFrequency").GetString());
        await using var db = h.Db();
        Assert.Equal(stored, (await db.NotificationSettings.AsNoTracking().SingleAsync()).DigestFrequency);
    }

    [Fact]
    public async Task Client_only_routing_needs_a_client_destination()
    {
        await using var h = new EndpointHarness(app => app.MapNotificationsEndpoints());

        var (nowhere, _) = await h.SendAsync("PUT", "/api/notification-routing", Admin(), Contoso,
            body: new { notifyMsp = false, notifyClient = true });
        var (teamsOnly, _) = await h.SendAsync("PUT", "/api/notification-routing", Admin(), Contoso,
            body: new { notifyMsp = false, notifyClient = true, teamsWebhookUrl = "https://contoso.webhook.office.com/webhookb2/x" });

        Assert.Equal(400, nowhere);
        Assert.Equal(200, teamsOnly);
    }

    [Fact]
    public async Task Delivery_history_hides_webhook_urls_saved_by_older_versions()
    {
        await using var h = new EndpointHarness(app => app.MapNotificationsEndpoints());
        await using (var db = h.Db(Contoso))
        {
            db.NotificationLogs.AddRange(
                new NotificationLog { Channel = "teams", PolicyName = "p", Target = "https://hooks.slack.test/services/T0/B0/SECRET" },
                new NotificationLog { Channel = "webhook", PolicyName = "p", Target = "https://siem.example.test/ingest?token=SECRET" },
                new NotificationLog { Channel = "email", PolicyName = "p", Target = "soc@contoso.test,it@contoso.test" });
            await db.SaveChangesAsync();
        }
        var analyst = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(ClaimTypes.Email, "analyst@msp.test"), new Claim(ClaimTypes.Role, AppRoles.Analyst)], "test"));

        var (status, body) = await h.SendAsync("GET", "/api/notification-log", analyst, Contoso);

        Assert.Equal(200, status);
        Assert.DoesNotContain("SECRET", body);
        var targets = JsonDocument.Parse(body).RootElement.EnumerateArray()
            .ToDictionary(l => l.GetProperty("channel").GetString()!, l => l.GetProperty("target").GetString());
        Assert.Equal("https://hooks.slack.test", targets["teams"]);
        Assert.Equal("https://siem.example.test", targets["webhook"]);
        Assert.Equal("soc@contoso.test,it@contoso.test", targets["email"]);
    }
}
