using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Data.Tenancy;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;

namespace M365SecurityDashboard.Api.Endpoints;

/// <summary>First-run setup: onboarding checklist, Graph permission reference, and the admin-only Graph credential wizard.</summary>
public static class SetupEndpoints
{
    private static async Task<IReadOnlyList<SetupPermissionStatus.Item>> ReadPermissionsAsync(
        AppDbContext db, CollectionRun? lastRun, ITenantContext tenant, GraphPermissionObservations observations, CancellationToken ct) =>
        SetupPermissionStatus.Evaluate(lastRun is not null, SetupPermissionStatus.FailedSources(lastRun?.SourceFailureDetails),
            await db.PurviewAuditStates.AsNoTracking().Select(s => s.Status).ToListAsync(ct), observations.For(tenant.Current));

    public static void MapSetupEndpoints(this WebApplication app)
    {
        // First-run / setup progress. Drives the onboarding checklist so a fresh install
        // gets "do these things" instead of a dashboard full of empty cards. Analyst-
        // readable; every signal comes from state the app already persists.
        app.MapGet("/api/setup/status", async (AppDbContext db, TenantGraphCredentials graphCreds, ITenantContext tenant, GraphPermissionObservations observations, CancellationToken ct) =>
        {
            var graphConfigured = await graphCreds.IsConfiguredAsync(ct);

            var lastRun = await db.CollectionRuns.AsNoTracking()
                .OrderByDescending(r => r.Id)
                .FirstOrDefaultAsync(ct);
            var hasCollected = lastRun is { Status: CollectionStatus.Completed };

            // A permission gap shows up as a source failure on an otherwise-complete run.
            // Optional permissions never hold the step back, but the step says when one is missing.
            var permissions = await ReadPermissionsAsync(db, lastRun, tenant, observations, ct);
            var missing = permissions.Where(p => p.Status == SetupPermissionStatus.Missing).ToList();
            var permissionGaps = (lastRun?.SourceFailures ?? 0) + missing.Count(p => !p.Optional);
            var optionalMissing = missing.Where(p => p.Optional).ToList();
            var permissionNote = optionalMissing.Count == 0 ? null
                : $"Optional and not granted: {string.Join("; ", optionalMissing.Select(p => $"{p.Permission} ({string.Join(", ", p.Features)})"))}.";

            var cfg = await db.NotificationSettings.AsNoTracking().FirstOrDefaultAsync(ct);
            var notificationsConfigured =
                (cfg?.EmailEnabled == true && !string.IsNullOrWhiteSpace(cfg.SmtpHost)) ||
                (cfg?.TeamsEnabled == true) ||
                (cfg?.WebhookEnabled == true);

            var policyCount = await db.AlertPolicies.CountAsync(p => p.Enabled, ct);
            var userCount = await db.AppUsers.CountAsync(ct);

            var steps = new[]
            {
                new { key = "graph", label = "Connect Microsoft Graph", done = graphConfigured,
                      hint = "Complete the setup wizard with your tenant and app registration.", page = "setup" },
                new { key = "collection", label = "Run the first collection", done = hasCollected,
                      hint = "Collect alerts from your tenant so the dashboard has data.", page = "overview" },
                new { key = "permissions", label = "Grant all required permissions", done = graphConfigured && permissionGaps == 0,
                      hint = "One or more Graph sources were denied. Open Collection Runs to see which permission is missing.", page = "alertcenter" },
                new { key = "notifications", label = "Set up a notification channel", done = notificationsConfigured,
                      hint = "Add email (SMTP), Teams, or a webhook so alerts reach you.", page = "alertcenter" },
                new { key = "policies", label = "Enable alert policies", done = policyCount > 0,
                      hint = "Enable at least one alert policy so Vigil365 raises alerts.", page = "alertcenter" },
                new { key = "users", label = "Invite your team", done = userCount > 1,
                      hint = "Add analysts and viewers so you are not the only account.", page = "users" },
            };

            return Results.Ok(new
            {
                complete = steps.All(s => s.done),
                completedCount = steps.Count(s => s.done),
                totalCount = steps.Length,
                steps,
                permissionNote,
            });
        }).RequireAuthorization("RequireAnalyst");

        // Live permissions reference: every collector source, its required Graph
        // application permission, and whether the last run could actually read it.
        // Turns "which permission do I need?" into a page instead of a support ticket.
        app.MapGet("/api/setup/permissions", async (AppDbContext db, ITenantContext tenant, GraphPermissionObservations observations, CancellationToken ct) =>
        {
            var lastRun = await db.CollectionRuns.AsNoTracking()
                .OrderByDescending(r => r.Id)
                .FirstOrDefaultAsync(ct);

            var items = (await ReadPermissionsAsync(db, lastRun, tenant, observations, ct))
                .Select(i => new { permission = i.Permission, features = i.Features, status = i.Status, optional = i.Optional });

            return Results.Ok(new { hasRun = lastRun is not null, permissions = items });
        }).RequireAuthorization("RequireAnalyst");

        // ── First-run setup wizard (Admin only) ──────────────────────────────────────────
        // Lets an Admin enter Graph credentials in the browser instead of editing JSON.
        // Current config status + non-secret values (never returns the secret).
        app.MapGet("/api/setup/graph", (IOptions<GraphOptions> opts) =>
        {
            var o = opts.Value;
            return Results.Ok(new
            {
                configured = o.IsConfigured(),
                tenantId = o.IsConfigured() ? o.TenantId : "",
                clientId = o.IsConfigured() ? o.ClientId : "",
                hasSecret = o.HasSecret(),
                hasCertificate = o.HasCertificate(),
                loginInstance = o.LoginInstance,
                baseUrl = o.BaseUrl,
                // Certificate wins when both are present — mirrors GraphApiClient.BuildCredential.
                authMode = o.HasCertificate() ? "certificate" : o.HasSecret() ? "secret" : "none",
            });
        }).RequireAuthorization("RequireAdmin");

        // Save + apply Graph credentials, then test the connection. Persists encrypted and
        // mutates the live GraphOptions singleton so collection works without a restart.
        app.MapPost("/api/setup/graph", async (
            GraphSetupRequest input, AppDbContext db, SecretProtector protector, AuditLogger audit,
            IOptions<GraphOptions> opts, IServiceProvider services, CancellationToken ct) =>
        {
            var tenantId = (input.TenantId ?? "").Trim();
            var clientId = (input.ClientId ?? "").Trim();
            var clientSecret = (input.ClientSecret ?? "").Trim();
            var loginInstance = (input.LoginInstance ?? "").Trim();
            var baseUrl = (input.BaseUrl ?? "").Trim();
            if (tenantId == "" || clientId == "")
                return Results.BadRequest(new { error = "Tenant ID and Client ID are required." });

            // Single-row table, so match on "the row" rather than on Id == 1: the
            // Id is store-generated, and assigning it made EF send it in the
            // INSERT, which an identity column rejects.
            var row = await db.GraphConfig.OrderBy(g => g.Id).FirstOrDefaultAsync(ct);
            if (row is null) { row = new GraphConfig(); db.GraphConfig.Add(row); }
            row.TenantId = tenantId;
            row.ClientId = clientId;
            // Keep the existing secret if the field was left blank (e.g. editing tenant only).
            if (clientSecret != "") row.ClientSecret = protector.Protect(clientSecret);
            if (loginInstance != "") row.LoginInstance = loginInstance;
            if (baseUrl != "") row.BaseUrl = baseUrl;
            row.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);

            // Apply over the live singleton so new GraphApiClient instances use it immediately.
            var o = opts.Value;
            o.TenantId = tenantId;
            o.ClientId = clientId;
            if (clientSecret != "") o.ClientSecret = clientSecret;
            if (loginInstance != "") o.LoginInstance = loginInstance;
            if (baseUrl != "") o.BaseUrl = baseUrl;

            await audit.WriteMspAsync("setup.graph", "settings", "graph", "Graph credentials updated", ct);

            // Test the connection with a fresh client (reads the just-mutated options),
            // in a scope with no tenant: these are the install's own credentials, so the
            // test must not run in whichever client is selected (as msp-app-status).
            string? testError = null;
            try
            {
                using var scope = services.CreateScope();
                var graph = scope.ServiceProvider.GetRequiredService<GraphApiClient>();
                await graph.GetSinglePageAsync("/v1.0/organization", ct);
            }
            catch (Exception ex) { testError = ex.Message; }

            return Results.Ok(new { saved = true, testOk = testError is null, testError });
        }).RequireAuthorization("RequireAdmin");

        // Read-only readiness check of the install's own app registration for MSP
        // onboarding (MSP_V12_PLAN.md M2): does it accept client consent, is the
        // /consented landing registered, does it request every permission in
        // graph-permissions.json? Always uses the install-wide credentials — the
        // MSP's own tenant — never the selected client's. Needs Application.Read.All
        // in the MSP tenant; without it the answer is "unknown" with the reason.
        // (This replaces the old in-app "register the MSP app" endpoint, which
        // shelled out to PowerShell and could not work on installed copies.)
        app.MapGet("/api/setup/msp-app-status", async (IServiceProvider services, IConfiguration config, HttpContext ctx, CancellationToken ct) =>
        {
            var expected = $"{(config["Auth:RedirectUri"] ?? $"{ctx.Request.Scheme}://{ctx.Request.Host}").TrimEnd('/')}/consented";
            using var scope = services.CreateScope(); // no tenant set → install-wide credentials
            var creds = await scope.ServiceProvider.GetRequiredService<TenantGraphCredentials>().ResolveAsync(ct);
            if (!creds.IsConfigured())
                return Results.Ok(MspAppStatus.Unreadable(expected, "Install-wide Graph credentials are not configured (Setup)."));

            var graph = scope.ServiceProvider.GetRequiredService<GraphApiClient>();
            try
            {
                var appObj = (await graph.GetSinglePageAsync(
                    $"/v1.0/applications(appId='{Uri.EscapeDataString(creds.ClientId)}')?$select=signInAudience,web,requiredResourceAccess", ct)).FirstOrDefault();
                var graphSp = (await graph.GetSinglePageAsync(
                    $"/v1.0/servicePrincipals(appId='{GraphPermissionList.GraphAppId}')?$select=appRoles", ct)).FirstOrDefault();
                if (appObj.ValueKind != JsonValueKind.Object || graphSp.ValueKind != JsonValueKind.Object)
                    return Results.Ok(MspAppStatus.Unreadable(expected, "Graph returned no application object for this install's client id."));
                return Results.Ok(MspAppStatus.Evaluate(appObj, graphSp, GraphPermissionList.Required.Select(p => p.Name), expected));
            }
            catch (HttpRequestException ex) when (ex.StatusCode is System.Net.HttpStatusCode.Forbidden or System.Net.HttpStatusCode.Unauthorized)
            {
                return Results.Ok(MspAppStatus.Unreadable(expected,
                    "Can't read the app registration: grant Application.Read.All to this app in your own tenant (not part of what clients consent to)."));
            }
            catch (Exception ex)
            {
                return Results.Ok(MspAppStatus.Unreadable(expected, $"Could not check the app registration: {ex.Message}"));
            }
        }).RequireAuthorization("RequireAdmin");
    }
}
