using M365SecurityDashboard.Api.Services;

namespace M365SecurityDashboard.Api.Tests;

public sealed class SecurityHeadersTests
{
    [Fact]
    public void The_browser_may_connect_only_to_Vigil365_and_Microsoft_sign_in()
    {
        var csp = SecurityHeaders.ContentSecurityPolicy("https://login.microsoftonline.com");
        var connect = csp.Split(';').Select(d => d.Trim()).Single(d => d.StartsWith("connect-src "));

        Assert.Equal("connect-src 'self' https://login.microsoftonline.com", connect);
    }

    [Fact]
    public void Scripts_load_only_from_Vigil365()
    {
        var csp = SecurityHeaders.ContentSecurityPolicy("https://login.microsoftonline.com");
        Assert.Contains("script-src 'self';", csp);
        Assert.Contains("object-src 'none';", csp);
        Assert.Contains("frame-ancestors 'none';", csp);
    }
}
