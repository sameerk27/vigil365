namespace M365SecurityDashboard.Api.Services;

public static class SecurityHeaders
{
    /// <summary>
    /// The page's Content-Security-Policy. connect-src is the whole list of origins
    /// the browser may call: Vigil365 itself and Microsoft sign-in. Nothing in the
    /// app uses WebSockets, so wss: is not allowed; allowing it would let injected
    /// script send data to any WebSocket host.
    /// </summary>
    public static string ContentSecurityPolicy(string signInAuthority) =>
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https:; font-src 'self' data:; " +
        $"connect-src 'self' {signInAuthority}; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self';";
}
