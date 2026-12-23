namespace M365SecurityDashboard.Api.Models;

/// <summary>
/// Graph credentials entered at runtime via the first-run setup wizard, so an
/// installer never has to hand-edit appsettings. Single row (Id = 1). The client
/// secret is stored DPAPI-encrypted at rest (via SecretProtector); when present,
/// these values are applied over the GraphOptions singleton at startup.
/// </summary>
public sealed class GraphConfig
{
    public int Id { get; set; } = 1;
    public string TenantId { get; set; } = "";
    public string ClientId { get; set; } = "";
    /// <summary>DPAPI-encrypted client secret. Never returned by the API.</summary>
    public string? ClientSecret { get; set; }
    public string? LoginInstance { get; set; }
    public string? BaseUrl { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>
    /// Startup: puts the saved values over the ones from config. The addresses matter on a sovereign
    /// cloud (GCC High, 21Vianet), which cannot be reached at the public ones.
    /// </summary>
    /// <param name="clientSecret">The decrypted secret, or null when none is stored or it can't be read.</param>
    public void ApplyTo(GraphOptions options, string? clientSecret)
    {
        options.TenantId = TenantId;
        options.ClientId = ClientId;
        if (!string.IsNullOrWhiteSpace(clientSecret)) options.ClientSecret = clientSecret;

        // The wizard always saves both addresses, so a saved public one may only be the form's default.
        // It must not undo a sovereign address someone set in appsettings.
        var defaults = new GraphOptions();
        if (IsChosen(LoginInstance, defaults.LoginInstance)) options.LoginInstance = LoginInstance!;
        if (IsChosen(BaseUrl, defaults.BaseUrl)) options.BaseUrl = BaseUrl!;
    }

    private static bool IsChosen(string? saved, string publicCloud) => !string.IsNullOrWhiteSpace(saved)
        && !string.Equals(saved.Trim().TrimEnd('/'), publicCloud, StringComparison.OrdinalIgnoreCase);
}
