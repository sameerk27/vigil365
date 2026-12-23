using M365SecurityDashboard.Api.Models;

namespace M365SecurityDashboard.Api.Tests;

/// <summary>What the setup wizard saved, applied over the config at startup.</summary>
public sealed class GraphConfigTests
{
    private const string UsLogin = "https://login.microsoftonline.us";
    private const string UsGraph = "https://graph.microsoft.us";

    [Fact]
    public void Saved_sovereign_addresses_survive_a_restart()
    {
        var options = new GraphOptions();
        new GraphConfig { TenantId = "t", ClientId = "c", LoginInstance = UsLogin, BaseUrl = UsGraph }.ApplyTo(options, "s");

        Assert.Equal(("t", "c", "s"), (options.TenantId, options.ClientId, options.ClientSecret));
        Assert.Equal((UsLogin, UsGraph), (options.LoginInstance, options.BaseUrl));
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("", " ")]
    [InlineData("https://login.microsoftonline.com/", "https://graph.microsoft.com/")] // the wizard's own defaults
    public void Saved_defaults_do_not_undo_addresses_set_in_appsettings(string? login, string? graph)
    {
        var options = new GraphOptions { ClientSecret = "from-config", LoginInstance = UsLogin, BaseUrl = UsGraph };
        new GraphConfig { TenantId = "t", ClientId = "c", LoginInstance = login, BaseUrl = graph }.ApplyTo(options, null);

        Assert.Equal("from-config", options.ClientSecret);
        Assert.Equal((UsLogin, UsGraph), (options.LoginInstance, options.BaseUrl));
    }
}
