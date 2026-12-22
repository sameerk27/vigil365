using System.Text.Json;
using M365SecurityDashboard.Api.Endpoints;
using M365SecurityDashboard.Api.Models;

namespace M365SecurityDashboard.Api.Tests;

public sealed class OverviewEndpointTests
{
    [Fact]
    public async Task Severity_counts_cover_open_security_alerts_only()
    {
        await using var h = new EndpointHarness(app => app.MapDashboardEndpoints(), mode: EditionMode.Single);
        SecurityAlert Alert(string id, AlertSeverity severity, bool resolved = false, M365ServiceArea service = M365ServiceArea.EntraId) => new()
        {
            ExternalId = id, Title = id, AlertType = "Test", Service = service, Severity = severity, IsResolved = resolved,
            DetectedAt = DateTimeOffset.UtcNow, LastUpdatedAt = DateTimeOffset.UtcNow,
        };
        await using (var db = h.Db(ClientTenant.DefaultId))
        {
            db.SecurityAlerts.AddRange(Alert("a", AlertSeverity.Critical), Alert("b", AlertSeverity.High), Alert("c", AlertSeverity.High),
                Alert("d", AlertSeverity.High, resolved: true), Alert("e", AlertSeverity.Medium, service: M365ServiceArea.ServiceHealth));
            await db.SaveChangesAsync();
        }

        var (_, body) = await h.SendAsync("GET", "/api/dashboard/overview", tenant: ClientTenant.DefaultId);

        var root = JsonDocument.Parse(body).RootElement;
        Assert.Equal(3, root.GetProperty("totalActive").GetInt32());
        Assert.Equal("""{"Critical":1,"High":2}""", string.Join("", root.GetProperty("bySeverity").EnumerateObject()
            .OrderBy(p => p.Name).Select((p, i) => $"{(i == 0 ? "{" : ",")}\"{p.Name}\":{p.Value}")) + "}");
    }
}
