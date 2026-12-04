using System.Text.Json;
using M365SecurityDashboard.Api.Endpoints;
using M365SecurityDashboard.Api.Models;

namespace M365SecurityDashboard.Api.Tests;

/// <summary>The Devices card never works from a device total it did not read.</summary>
public sealed class DevicesEndpointTests
{
    [Fact]
    public async Task Without_Graph_the_device_total_and_compliance_rate_are_unknown_not_invented()
    {
        await using var h = new EndpointHarness(app => app.MapDashboardEndpoints(), mode: EditionMode.Single);
        await using (var db = h.Db(ClientTenant.DefaultId))
        {
            db.SecurityAlerts.Add(new SecurityAlert
            {
                ExternalId = "dev-1", Title = "Non-compliant device: PC1", AlertType = "NonCompliantDevice",
                Service = M365ServiceArea.Intune, Severity = AlertSeverity.High, DeviceName = "PC1",
                DetectedAt = DateTimeOffset.UtcNow, LastUpdatedAt = DateTimeOffset.UtcNow,
            });
            await db.SaveChangesAsync();
        }

        var (status, body) = await h.SendAsync("GET", "/api/dashboard/devices", tenant: ClientTenant.DefaultId);

        Assert.Equal(200, status);
        var root = JsonDocument.Parse(body).RootElement;
        Assert.Equal(1, root.GetProperty("nonCompliant").GetInt32());
        Assert.Equal(JsonValueKind.Null, root.GetProperty("totalDevices").ValueKind);   // was 120
        Assert.Equal(JsonValueKind.Null, root.GetProperty("compliancePct").ValueKind);
    }
}
