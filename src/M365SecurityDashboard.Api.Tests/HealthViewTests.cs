using System.Text.Json;
using System.Text.Json.Nodes;
using M365SecurityDashboard.Api.Endpoints;

namespace M365SecurityDashboard.Api.Tests;

public sealed class HealthViewTests
{
    [Fact]
    public void An_anonymous_caller_gets_the_status_and_time_only()
    {
        var json = JsonSerializer.SerializeToNode(HealthView.Public("degraded", DateTimeOffset.UnixEpoch),
            new JsonSerializerOptions(JsonSerializerDefaults.Web))!.AsObject();

        Assert.Equal(["status", "checkedAt"], json.Select(p => p.Key));
        Assert.Equal("degraded", (string)json["status"]!);
    }

    [Fact]
    public void The_database_error_shown_never_carries_driver_detail()
    {
        Assert.DoesNotContain("Server=", HealthView.DatabaseUnreachable);
        Assert.Contains("server log", HealthView.DatabaseUnreachable);
    }
}
