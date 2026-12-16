namespace M365SecurityDashboard.Api.Endpoints;

/// <summary>Logger category for /health.</summary>
public sealed class HealthCheckLog;

/// <summary>What /health tells a caller who has not signed in.</summary>
public static class HealthView
{
    public const string DatabaseUnreachable = "The database could not be reached. The server log has the details.";

    /// <summary>
    /// Status and time only. Database size, version, failing clients and collection
    /// times help an attacker map the install and are none of a probe's business.
    /// </summary>
    public static object Public(string status, DateTimeOffset checkedAt) => new { status, checkedAt };
}
