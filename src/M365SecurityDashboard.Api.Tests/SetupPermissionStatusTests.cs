using System.Text.Json;
using M365SecurityDashboard.Api.Endpoints;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace M365SecurityDashboard.Api.Tests;

/// <summary>Setup never calls a permission working when nothing has checked it.</summary>
public sealed class SetupPermissionStatusTests
{
    private static readonly Dictionary<string, bool> NothingObserved = [];

    private static SetupPermissionStatus.Item Find(IEnumerable<SetupPermissionStatus.Item> items, string name) => items.Single(i => i.Permission == name);

    [Fact]
    public void Every_listed_permission_appears_and_an_unchecked_one_says_so()
    {
        var items = SetupPermissionStatus.Evaluate(true, SetupPermissionStatus.FailedSources(null), [], NothingObserved);

        var names = items.SelectMany(i => i.Permission.Split(" and ")).ToList();
        Assert.Empty(GraphPermissionList.Required.Concat(GraphPermissionList.Optional).Select(p => p.Name).Except(names));
        Assert.Equal(items.Count, items.Select(i => i.Permission).Distinct().Count());
        Assert.Equal(SetupPermissionStatus.Granted, Find(items, "SecurityAlert.Read.All").Status);
        Assert.Equal(SetupPermissionStatus.Unknown, Find(items, "Policy.Read.All").Status);
        Assert.True(Find(items, "AuditLogsQuery.Read.All").Optional);
    }

    [Theory]
    [InlineData("NeedsPermission", "missing")]
    [InlineData("Ok", "granted")]
    [InlineData("Waiting", "granted")]
    [InlineData("Failed", "unknown")]
    public void The_audit_feed_decides_the_audit_search_permission(string feed, string expected) =>
        Assert.Equal(expected, Find(SetupPermissionStatus.Evaluate(true, SetupPermissionStatus.FailedSources(null), [feed], NothingObserved), "AuditLogsQuery.Read.All").Status);

    [Fact]
    public void A_failed_source_or_a_refused_dashboard_call_is_a_missing_permission()
    {
        var failed = SetupPermissionStatus.FailedSources("""[{"source":"Risky users","error":"403"}]""");
        var items = SetupPermissionStatus.Evaluate(true, failed, [], new Dictionary<string, bool> { ["SecurityIdentitiesHealth.Read.All"] = false, ["Policy.Read.All"] = true });

        Assert.Equal("missing", Find(items, "IdentityRiskyUser.Read.All").Status);
        Assert.Equal("missing", Find(items, "SecurityIdentitiesHealth.Read.All").Status);
        Assert.Equal("granted", Find(items, "Policy.Read.All").Status);
    }

    [Theory]
    [InlineData("403 Forbidden: accessDenied", true)]
    [InlineData("403 Forbidden: Tenant does not have a premium license", false)]
    [InlineData("429 TooManyRequests", false)]
    [InlineData(null, false)]
    public void Only_a_refusal_that_a_permission_would_fix_counts(string? message, bool expected) =>
        Assert.Equal(expected, GraphErrorHint.IsMissingPermission(message));

    [Fact]
    public void Observations_stay_with_their_tenant()
    {
        var seen = new GraphPermissionObservations();
        var other = Guid.NewGuid();
        seen.Record(ClientTenant.DefaultId, "Policy.Read.All", false);
        Assert.Empty(seen.For(other));
        Assert.False(seen.For(ClientTenant.DefaultId)["Policy.Read.All"]);
    }

    [Fact]
    public async Task A_missing_optional_permission_is_named_but_does_not_hold_setup_back()
    {
        await using var h = new EndpointHarness(app => app.MapSetupEndpoints(), mode: EditionMode.Single,
            services: s => { s.AddSingleton<GraphPermissionObservations>(); s.AddScoped<GraphApiClient>(_ => null!); });
        await using (var db = h.Db(ClientTenant.DefaultId))
        {
            db.PurviewAuditStates.Add(new PurviewAuditState { Feed = "powerPlatform", Status = "NeedsPermission" });
            await db.SaveChangesAsync();
        }

        var (status, body) = await h.SendAsync("GET", "/api/setup/status", tenant: ClientTenant.DefaultId);

        Assert.Equal(200, status);
        Assert.Contains("AuditLogsQuery.Read.All", JsonDocument.Parse(body).RootElement.GetProperty("permissionNote").GetString());
    }
}
