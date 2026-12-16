using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;

namespace M365SecurityDashboard.Api.Endpoints;

/// <summary>Anonymous health probe plus the sign-in surface (/api/auth/config, /api/auth/me).</summary>
public static class AuthHealthEndpoints
{
    public static void MapAuthHealthEndpoints(this WebApplication app)
    {
        // Health endpoint for monitoring / orchestration (Docker HEALTHCHECK, k8s probes,
        // uptime monitors). Reports DB connectivity, Graph configuration, and freshness of
        // the last collection run. No Graph call is made — probes fire frequently and must
        // stay cheap. 200 = healthy/degraded (app can serve traffic), 503 = DB unreachable.
        // An anonymous caller (a probe, or anyone on the network) gets the status and time
        // only; the status code is what probes act on. The detail is for signed-in users.
        app.MapGet("/health", async (HttpContext http, AppDbContext db, IOptions<GraphOptions> options, IOptions<DatabaseOptions> dbOptions,
            ILogger<HealthCheckLog> logger, CancellationToken ct) =>
        {
            var dbOk = false;
            string? dbError = null;
            long? dbSize = null;
            var sizeWarning = false;
            object? lastCollection = null;
            var collectionFresh = (bool?)null;
            // A count only: this endpoint is anonymous, so client names stay out of it.
            var failingClients = 0;

            try
            {
                dbOk = await db.Database.CanConnectAsync(ct);
                if (dbOk)
                {
                    dbSize = await Data.DatabaseProviderSetup.QueryDatabaseSizeBytesAsync(db, ct);
                    var limit = dbOptions.Value.SizeWarningBytes;
                    sizeWarning = limit > 0 && dbSize is long size && size >= limit;
                    // One client that keeps failing is enough to need attention, even when
                    // another client collected a minute ago (the freshness check below).
                    failingClients = await db.ClientTenants.AsNoTracking().CountAsync(t => t.IsActive
                        && (t.LastCollectionStatus == ClientHealth.Failed || t.LastCollectionStatus == ClientHealth.Unreadable), ct);
                    // Anonymous probe, no tenant context: install-level freshness is
                    // "has ANY tenant collected recently", hence the cross-tenant read.
                    var lastRun = await db.CrossTenant<CollectionRun>().AsNoTracking()
                        .OrderByDescending(r => r.StartedAt).FirstOrDefaultAsync(ct);
                    if (lastRun is not null)
                    {
                        var staleAfter = TimeSpan.FromMinutes(Math.Max(options.Value.CollectionIntervalMinutes, 1) * 2);
                        collectionFresh = DateTimeOffset.UtcNow - lastRun.StartedAt <= staleAfter;
                        lastCollection = new
                        {
                            startedAt = lastRun.StartedAt,
                            status = lastRun.Status.ToString(),
                            alertsUpserted = lastRun.AlertsUpserted,
                            fresh = collectionFresh,
                            // The window "fresh" uses, so a signed-in view can judge one
                            // client's own last run by it: this run may be another client's.
                            staleAfterMinutes = (int)staleAfter.TotalMinutes
                        };
                    }
                }
            }
            // The driver's own message can name the server, port and login; it goes
            // to the log, and the response says only that the database was not reached.
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                logger.LogError(ex, "Health check: database unreachable");
                dbError = HealthView.DatabaseUnreachable;
            }

            var graphConfigured = options.Value.IsConfigured();
            var status = !dbOk ? "unhealthy"
                : !graphConfigured || collectionFresh == false || sizeWarning || failingClients > 0 ? "degraded"
                : "healthy";

            var checkedAt = DateTimeOffset.UtcNow;
            object body = http.User.Identity?.IsAuthenticated != true ? HealthView.Public(status, checkedAt) : new
            {
                status,
                version = typeof(Program).Assembly.GetName().Version?.ToString(3),
                checks = new
                {
                    database = new { ok = dbOk, error = dbError, sizeBytes = dbSize, sizeWarning, sizeWarningBytes = dbOptions.Value.SizeWarningBytes },
                    graph = new { configured = graphConfigured },
                    clients = new { failing = failingClients },
                    collection = lastCollection
                },
                checkedAt
            };
            return dbOk ? Results.Ok(body) : Results.Json(body, statusCode: StatusCodes.Status503ServiceUnavailable);
        }).AllowAnonymous();

        // Public endpoint — returns only the non-secret config needed to initialise MSAL in the browser.
        // The login identity comes from AzureAd (set in appsettings.Production.json / user secrets);
        // fall back to Graph for older single-section setups.
        app.MapGet("/api/auth/config", (IConfiguration config) =>
        {
            string Pick(string azureAdKey, string graphKey)
            {
                var v = config[azureAdKey];
                if (!string.IsNullOrWhiteSpace(v) && !v.StartsWith("YOUR_", StringComparison.OrdinalIgnoreCase)) return v;
                var g = config[graphKey];
                return (!string.IsNullOrWhiteSpace(g) && !g.StartsWith("YOUR_", StringComparison.OrdinalIgnoreCase)) ? g : "";
            }
            return Results.Ok(new
            {
                instance = config["AzureAd:Instance"] ?? "https://login.microsoftonline.com/",
                clientId = Pick("AzureAd:ClientId", "Graph:ClientId"),
                tenantId = Pick("AzureAd:TenantId", "Graph:TenantId"),
                redirectUri = config["Auth:RedirectUri"] ?? "http://localhost:5173",
                // "Single" | "Msp" — the client gates the MSP surface on it.
                mode = (config.GetSection(EditionOptions.SectionName).Get<EditionOptions>() ?? new EditionOptions()).Mode.ToString(),
            });
        }).AllowAnonymous();

        // Returns the signed-in user's identity and role, and upserts their AppUsers row.
        // Bootstrap: if Auth:BootstrapAdminEmail is configured, only that email becomes
        // Admin on first sign-in; otherwise the first user to ever sign in becomes Admin.
        // Everyone else defaults to Viewer until an Admin promotes them.
        app.MapGet("/api/auth/me", async (
            System.Security.Claims.ClaimsPrincipal principal, AppDbContext db, IConfiguration config,
            Microsoft.Extensions.Caching.Memory.IMemoryCache cache, AuditLogger audit, CancellationToken ct) =>
        {
            var email = AuthHelpers.GetEmail(principal);
            var displayName = AuthHelpers.GetDisplayName(principal);
            if (string.IsNullOrEmpty(email)) return Results.BadRequest(new { error = "Token has no email claim." });

            var now = DateTimeOffset.UtcNow;
            var user = await db.AppUsers.FirstOrDefaultAsync(u => u.Email == email, ct);
            var isFirstSignIn = false;
            var isNewSession = false;
            if (user is null)
            {
                var bootstrapEmail = (config["Auth:BootstrapAdminEmail"] ?? "").Trim().ToLowerInvariant();
                string role;
                if (!string.IsNullOrEmpty(bootstrapEmail))
                    role = email == bootstrapEmail ? AppRoles.Admin : AppRoles.Viewer;
                else
                    role = await db.AppUsers.AnyAsync(ct) ? AppRoles.Viewer : AppRoles.Admin;

                user = new AppUser { Email = email, DisplayName = displayName, Role = role, CreatedAt = now, LastSeenAt = now };
                db.AppUsers.Add(user);
                isFirstSignIn = true;
                // The claims transformation may have cached the default Viewer role for
                // this email before the row existed — evict so the real role applies now.
                cache.Remove(RoleClaimsTransformation.RoleCacheKey(email));
            }
            else
            {
                // Treat a gap of > 1h since the last request as a new sign-in session so
                // the audit trail covers sign-ins without logging every page load.
                isNewSession = now - user.LastSeenAt > TimeSpan.FromHours(1);
                user.LastSeenAt = now;
                if (!string.IsNullOrEmpty(displayName)) user.DisplayName = displayName;
            }
            await db.SaveChangesAsync(ct);

            if (isFirstSignIn)
                await audit.WriteMspAsync("auth.first_signin", "user", email, $"first sign-in, role {user.Role}", ct);
            else if (isNewSession)
                await audit.WriteMspAsync("auth.signin", "user", email, $"signed in as {user.Role}", ct);

            return Results.Ok(new { name = user.DisplayName ?? "", email = user.Email, role = user.Role });
        });
    }
}
