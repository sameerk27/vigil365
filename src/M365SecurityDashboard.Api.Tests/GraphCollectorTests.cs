using System.Net;
using System.Text;
using Azure.Core;
using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace M365SecurityDashboard.Api.Tests;

/// <summary>
/// A collection run against a scripted Graph: what it records when nothing
/// comes back, and how alerts that drop out of a filtered feed are resolved.
/// </summary>
public sealed class GraphCollectorTests
{
    private const string NonCompliantFilter = "complianceState eq 'noncompliant'";

    /// <summary>Answers by URL: the first responder whose key the decoded URL contains; otherwise an empty page.</summary>
    private sealed class ScriptedGraph(Dictionary<string, Func<HttpResponseMessage>> responders, HttpStatusCode? everything = null) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            if (everything is HttpStatusCode all) return Task.FromResult(new HttpResponseMessage(all) { Content = new StringContent("{}") });
            var url = Uri.UnescapeDataString(request.RequestUri!.ToString());
            var match = responders.FirstOrDefault(r => url.Contains(r.Key, StringComparison.Ordinal));
            return Task.FromResult(match.Value?.Invoke() ?? Json("""{"value":[]}"""));
        }
    }

    private sealed class FixedToken : TokenCredential
    {
        public override AccessToken GetToken(TokenRequestContext c, CancellationToken ct) => new("token", DateTimeOffset.MaxValue);
        public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext c, CancellationToken ct) => new(GetToken(c, ct));
    }

    private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    private static HttpResponseMessage Status(HttpStatusCode code) => new(code) { Content = new StringContent("{}") };

    private static GraphCollector Collector(AppDbContext db, HttpMessageHandler graph)
    {
        var options = new GraphOptions
        {
            TenantId = "11111111-1111-1111-1111-111111111111", ClientId = "c", ClientSecret = "s", BaseUrl = "https://graph.test",
            ExchangeQuarantinePath = "/beta/quarantine", MailFlowIssuesPath = "/v1.0/mailflow",
        };
        var metrics = new GraphMetrics();
        var credentials = new TenantGraphCredentials(db, TestTenancy.For(TestTenancy.Default), Options.Create(options),
            new SecretProtector(new EphemeralDataProtectionProvider(), NullLogger<SecretProtector>.Instance),
            Options.Create(new EditionOptions()));
        var client = new GraphApiClient(new HttpClient(graph), options, new FixedToken(), metrics);
        return new GraphCollector(db, client, Options.Create(options), credentials, metrics, NullLogger<GraphCollector>.Instance);
    }

    private static void SeedOpenDevices(AppDbContext db, params string[] ids)
    {
        foreach (var id in ids)
            db.SecurityAlerts.Add(new SecurityAlert
            {
                Service = M365ServiceArea.Intune, AlertType = "NonCompliantDevice", ExternalId = id, Severity = AlertSeverity.High,
                Title = id, DetectedAt = DateTimeOffset.UtcNow.AddDays(-1), LastUpdatedAt = DateTimeOffset.UtcNow.AddDays(-1),
            });
        db.SaveChanges();
    }

    private static async Task<bool> IsResolvedAsync(AppDbContext db, string externalId)
        => (await db.SecurityAlerts.AsNoTracking().SingleAsync(a => a.ExternalId == externalId)).IsResolved;

    [Fact]
    public async Task A_run_where_every_source_fails_is_failed_with_the_reason_and_records_no_trend()
    {
        using var db = TestAppDbContextFactory.Create();
        var run = await Collector(db, new ScriptedGraph(new(), everything: HttpStatusCode.Unauthorized)).CollectAsync(CancellationToken.None);

        Assert.Equal(CollectionStatus.Failed, run.Status);
        Assert.StartsWith("Every Graph source failed.", run.Error);
        Assert.Empty(await db.TrendSnapshots.ToListAsync()); // no all-zero Secure Score / MFA point
    }

    [Fact]
    public async Task A_device_that_drops_out_of_the_non_compliant_feed_is_resolved()
    {
        using var db = TestAppDbContextFactory.Create();
        SeedOpenDevices(db, "dev-1", "dev-2");
        var graph = new ScriptedGraph(new()
        {
            [NonCompliantFilter] = () => Json("""{"value":[{"id":"dev-2","deviceName":"PC2","complianceState":"noncompliant"}]}"""),
        });

        var run = await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.Equal(CollectionStatus.Completed, run.Status);
        Assert.True(await IsResolvedAsync(db, "dev-1"));  // now compliant
        Assert.False(await IsResolvedAsync(db, "dev-2")); // still returned
    }

    [Fact]
    public async Task The_non_compliant_feed_asks_for_noncompliant_devices_and_never_alerts_on_a_compliant_one()
    {
        // managedDevices does not apply "complianceState ne 'compliant'": in a real tenant it returned the
        // compliant devices, each opened as non-compliant. The feed now asks with eq, and a row whose state
        // is not noncompliant is dropped whatever the filter returned (so an alert opened for it resolves).
        using var db = TestAppDbContextFactory.Create();
        SeedOpenDevices(db, "dev-ok");
        var graph = new ScriptedGraph(new()
        {
            [NonCompliantFilter] = () => Json("""{"value":[{"id":"dev-bad","deviceName":"PC1","complianceState":"noncompliant"},{"id":"dev-ok","deviceName":"PC2","complianceState":"compliant"},{"id":"dev-grace","deviceName":"PC3","complianceState":"inGracePeriod"}]}"""),
        });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.False(await IsResolvedAsync(db, "dev-bad"));
        Assert.True(await IsResolvedAsync(db, "dev-ok"));
        Assert.False(await db.SecurityAlerts.AnyAsync(a => a.ExternalId == "dev-grace"));
    }

    [Fact]
    public async Task A_failed_source_resolves_nothing()
    {
        using var db = TestAppDbContextFactory.Create();
        SeedOpenDevices(db, "dev-1");
        var graph = new ScriptedGraph(new() { [NonCompliantFilter] = () => Status(HttpStatusCode.Forbidden) });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.False(await IsResolvedAsync(db, "dev-1"));
    }

    [Fact]
    public async Task A_truncated_read_resolves_nothing()
    {
        using var db = TestAppDbContextFactory.Create();
        SeedOpenDevices(db, "dev-1");
        var graph = new ScriptedGraph(new()
        {
            ["/page-2"] = () => Status(HttpStatusCode.ServiceUnavailable),
            [NonCompliantFilter] = () => Json("""{"value":[{"id":"dev-2","deviceName":"PC2","complianceState":"noncompliant"}],"@odata.nextLink":"https://graph.test/page-2"}"""),
        });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.False(await IsResolvedAsync(db, "dev-1")); // may be on the page that failed
        Assert.False(await IsResolvedAsync(db, "dev-2"));
    }

    [Fact]
    public async Task A_partial_audit_log_read_saves_nothing_and_says_so_then_the_next_run_saves_it_all()
    {
        using var db = TestAppDbContextFactory.Create();
        var secondPageFails = true;
        const string page1 = """{"value":[{"id":"a-new","activityDisplayName":"Add member to role","activityDateTime":"2026-12-04T10:00:00Z"}],"@odata.nextLink":"https://graph.test/audit-page-2"}""";
        const string page2 = """{"value":[{"id":"a-old","activityDisplayName":"Update user","activityDateTime":"2026-12-04T09:00:00Z"}]}""";
        var graph = new ScriptedGraph(new()
        {
            ["/audit-page-2"] = () => secondPageFails ? Status(HttpStatusCode.ServiceUnavailable) : Json(page2),
            ["/auditLogs/directoryAudits"] = () => Json(page1),
        });

        var first = await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.Empty(db.AuditEvents);
        Assert.Contains(GraphCollector.PartialAuditReadMessage, first.SourceFailureDetails);

        secondPageFails = false;
        await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.Equal(["a-new", "a-old"], db.AuditEvents.Select(e => e.ExternalId).OrderBy(x => x).ToArray());
    }

    private static void SeedMfaRow(AppDbContext db, string id, bool registered)
    {
        db.SecurityAlerts.Add(new SecurityAlert
        {
            Service = M365ServiceArea.EntraId, AlertType = "MfaStatus", ExternalId = id, Severity = AlertSeverity.Informational,
            Title = id, IsResolved = registered, DetectedAt = DateTimeOffset.UtcNow.AddDays(-1), LastUpdatedAt = DateTimeOffset.UtcNow.AddDays(-1),
        });
        db.SaveChanges();
    }

    [Fact]
    public async Task Someone_who_left_the_MFA_report_is_not_counted_as_registered_and_guests_are_left_out()
    {
        using var db = TestAppDbContextFactory.Create();
        SeedMfaRow(db, "left", registered: true);
        SeedMfaRow(db, "guest", registered: false);
        var graph = new ScriptedGraph(new()
        {
            ["userRegistrationDetails"] = () => Json("""
                {"value":[
                  {"id":"m1","userPrincipalName":"a@x.com","userType":"member","isMfaRegistered":true},
                  {"id":"m2","userPrincipalName":"b@x.com","userType":"member","isMfaRegistered":false},
                  {"id":"guest","userPrincipalName":"c@y.com","userType":"guest","isMfaRegistered":false}]}
                """),
        });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        var ids = await db.SecurityAlerts.AsNoTracking().Where(a => a.AlertType == "MfaStatus").Select(a => a.ExternalId).ToListAsync();
        Assert.Equal(new[] { "m1", "m2" }, ids.OrderBy(i => i));
    }

    [Fact]
    public async Task MFA_coverage_in_the_trend_leaves_guests_out()
    {
        using var db = TestAppDbContextFactory.Create();
        var graph = new ScriptedGraph(new()
        {
            ["userRegistrationDetails"] = () => Json("""
                {"value":[
                  {"id":"m1","userType":"member","isMfaRegistered":true},
                  {"id":"m2","userType":"member","isMfaRegistered":false},
                  {"id":"g1","userType":"guest","isMfaRegistered":false},
                  {"id":"g2","userType":"guest","isMfaRegistered":false}]}
                """),
            ["secureScores"] = () => Json("""{"value":[{"currentScore":30,"maxScore":60}]}"""),
        });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        var snap = await db.TrendSnapshots.SingleAsync();
        Assert.Equal(50.0, snap.MfaCoveragePct);
        Assert.Equal(50.0, snap.SecureScorePct);
    }

    [Fact]
    public async Task A_trend_value_that_could_not_be_read_is_empty_not_zero()
    {
        using var db = TestAppDbContextFactory.Create();
        var graph = new ScriptedGraph(new()
        {
            ["/mfa-page-2"] = () => Status(HttpStatusCode.ServiceUnavailable),
            ["userRegistrationDetails"] = () => Json("""{"value":[{"id":"m1","userType":"member","isMfaRegistered":true}],"@odata.nextLink":"https://graph.test/mfa-page-2"}"""),
            ["secureScores"] = () => Status(HttpStatusCode.Forbidden),
        });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        var snap = await db.TrendSnapshots.SingleAsync();
        Assert.Null(snap.MfaCoveragePct);   // half a list is not the tenant's coverage
        Assert.Null(snap.SecureScorePct);
    }

    [Fact]
    public async Task An_empty_MFA_report_removes_nobody()
    {
        using var db = TestAppDbContextFactory.Create();
        SeedMfaRow(db, "m1", registered: true);

        await Collector(db, new ScriptedGraph(new())).CollectAsync(CancellationToken.None);

        Assert.True(await db.SecurityAlerts.AnyAsync(a => a.ExternalId == "m1"));
    }

    [Fact]
    public async Task A_remediated_or_dismissed_risky_user_is_not_counted_as_risky()
    {
        using var db = TestAppDbContextFactory.Create();
        var graph = new ScriptedGraph(new()
        {
            ["/identityProtection/riskyUsers"] = () => Json("""
                {"value":[
                  {"id":"u1","userPrincipalName":"a@x.com","riskLevel":"high","riskState":"atRisk"},
                  {"id":"u2","userPrincipalName":"b@x.com","riskLevel":"high","riskState":"remediated"},
                  {"id":"u3","userPrincipalName":"c@x.com","riskLevel":"medium","riskState":"dismissed"}]}
                """),
        });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.False(await IsResolvedAsync(db, "u1"));
        Assert.True(await IsResolvedAsync(db, "u2"));
        Assert.True(await IsResolvedAsync(db, "u3"));
    }

    /// <summary>Stands in for a database constraint, which the in-memory provider does not enforce.</summary>
    private sealed class RefuseSaving(Func<object, bool> refused) : SaveChangesInterceptor
    {
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData data, InterceptionResult<int> result, CancellationToken ct = default)
            => data.Context!.ChangeTracker.Entries().Any(e => e.State == EntityState.Added && refused(e.Entity))
                ? throw new DbUpdateException("The database refused a row.")
                : ValueTask.FromResult(result);
    }

    private static AppDbContext DbRefusing(Func<object, bool> refused) => new(
        new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).AddInterceptors(new RefuseSaving(refused)).Options,
        TestTenancy.For(TestTenancy.Default));

    [Fact]
    public async Task The_same_row_twice_in_one_read_is_stored_once_with_the_later_values()
    {
        using var db = TestAppDbContextFactory.Create();
        var graph = new ScriptedGraph(new()
        {
            [NonCompliantFilter] = () => Json("""{"value":[{"id":"dev-1","deviceName":"OLD","complianceState":"noncompliant"},{"id":"dev-1","deviceName":"NEW","complianceState":"noncompliant"}]}"""),
        });

        var run = await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.Equal(CollectionStatus.Completed, run.Status);
        Assert.Equal("NEW", (await db.SecurityAlerts.SingleAsync(a => a.ExternalId == "dev-1")).DeviceName);
    }

    [Fact]
    public async Task Text_longer_than_its_column_is_cut_to_fit()
    {
        using var db = TestAppDbContextFactory.Create();
        var graph = new ScriptedGraph(new()
        {
            ["/security/alerts_v2?$top=50"] = () => Json($$"""{"value":[{"id":"a1","title":"{{new string('t', 900)}}","description":"{{new string('d', 9000)}}","alertWebUrl":"https://x.test/{{new string('u', 3000)}}"}]}"""),
        });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        var row = await db.SecurityAlerts.SingleAsync(a => a.ExternalId == "a1");
        Assert.Equal(512, row.Title.Length);
        Assert.Equal(4000, row.Description!.Length);
        Assert.Null(row.PortalUrl);
    }

    [Fact]
    public async Task A_malware_alert_is_stored_once_and_an_older_second_copy_is_closed()
    {
        using var db = TestAppDbContextFactory.Create();
        db.SecurityAlerts.Add(new SecurityAlert { Service = M365ServiceArea.DefenderXdr, AlertType = "Alert", ExternalId = "mal", Title = "old copy", DetectedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
        // The same page answers both reads, so this also covers Graph not applying the category filter.
        var graph = new ScriptedGraph(new()
        {
            ["/security/alerts_v2"] = () => Json("""{"value":[{"id":"mal","title":"M","category":"Malware","status":"new"},{"id":"phish","title":"P","category":"InitialAccess","status":"new"}]}"""),
        });

        await Collector(db, graph).CollectAsync(CancellationToken.None);

        var open = await db.SecurityAlerts.Where(a => !a.IsResolved).OrderBy(a => a.ExternalId).Select(a => a.AlertType + ":" + a.ExternalId).ToListAsync();
        Assert.Equal(["MalwareDetection:mal", "Alert:phish"], open);
    }

    [Fact]
    public async Task Rows_the_database_refuses_cost_their_own_source_not_the_run()
    {
        using var db = DbRefusing(e => e is SecurityAlert { ExternalId: "bad" });
        var graph = new ScriptedGraph(new()
        {
            ["/identityProtection/riskyUsers"] = () => Json("""{"value":[{"id":"bad","riskLevel":"high","riskState":"atRisk"}]}"""),
            [NonCompliantFilter] = () => Json("""{"value":[{"id":"dev-1","deviceName":"PC1","complianceState":"noncompliant"}]}"""),
        });

        var run = await Collector(db, graph).CollectAsync(CancellationToken.None);

        Assert.Equal(CollectionStatus.Completed, run.Status);
        Assert.Equal((1, 1), (run.SourceFailures, run.AlertsUpserted));
        Assert.Contains("could not be saved", run.SourceFailureDetails);
        Assert.Equal("dev-1", (await db.SecurityAlerts.AsNoTracking().SingleAsync()).ExternalId);
    }

    [Fact]
    public async Task A_run_that_cannot_be_saved_is_recorded_as_failed_and_leaves_the_context_usable()
    {
        using var db = DbRefusing(e => e is TrendSnapshot);
        // The worker holds the tenant's health row on this same context and updates it after a failure.
        var health = new ClientTenant { Id = Guid.NewGuid(), Name = "Contoso" };
        db.ClientTenants.Add(health);
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<DbUpdateException>(() => Collector(db, new ScriptedGraph(new())).CollectAsync(CancellationToken.None));
        health.LastError = "recorded";
        await db.SaveChangesAsync();

        Assert.Equal(CollectionStatus.Failed, (await db.CollectionRuns.AsNoTracking().SingleAsync()).Status);
        Assert.Equal("recorded", (await db.ClientTenants.AsNoTracking().SingleAsync(t => t.Id == health.Id)).LastError);
    }
}
