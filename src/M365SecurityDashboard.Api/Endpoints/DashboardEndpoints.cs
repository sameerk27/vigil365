using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;
using M365SecurityDashboard.Api.Services.Common;
using static M365SecurityDashboard.Api.Services.Common.JsonRead;

namespace M365SecurityDashboard.Api.Endpoints;

/// <summary>Read-only dashboard panels (tenant posture, identity, devices, Defender/Purview signals) plus the derived security recommendations feed.</summary>
public static class DashboardEndpoints
{
    public static void MapDashboardEndpoints(this WebApplication app)
    {
        app.MapGet("/api/dashboard/overview", async (AppDbContext db, CancellationToken ct) =>
        {
            var since = DateTimeOffset.UtcNow.AddDays(-30);
            // Service-health advisories are availability noise, not security signal —
            // they get their own count and never inflate the alert KPIs.
            var alerts = db.SecurityAlerts.AsNoTracking()
                .Where(a => !a.IsResolved && a.Service != M365ServiceArea.ServiceHealth);
            var totalActive = await alerts.CountAsync(ct);
            var high = await alerts.CountAsync(a => a.Severity == AlertSeverity.High || a.Severity == AlertSeverity.Critical, ct);
            var critical = await alerts.CountAsync(a => a.Severity == AlertSeverity.Critical, ct);
            var advisories = await db.SecurityAlerts.AsNoTracking()
                .CountAsync(a => !a.IsResolved && a.Service == M365ServiceArea.ServiceHealth, ct);
            var lastRun = await db.CollectionRuns.AsNoTracking().OrderByDescending(r => r.StartedAt).FirstOrDefaultAsync(ct);

            var bySeverity = (await alerts
                .GroupBy(a => a.Severity)
                .Select(g => new { g.Key, Count = g.Count() })
                .ToListAsync(ct)).ToDictionary(g => g.Key.ToString(), g => g.Count);

            var byService = await alerts
                .GroupBy(a => a.Service)
                .Select(g => new { service = g.Key.ToString(), count = g.Count() })
                .OrderByDescending(x => x.count)
                .ToListAsync(ct);

            var trends = await db.SecurityAlerts.AsNoTracking()
                .Where(a => a.DetectedAt >= since && a.Service != M365ServiceArea.ServiceHealth)
                .GroupBy(a => new { Date = a.DetectedAt.Date, a.Severity })
                .Select(g => new { date = g.Key.Date, severity = g.Key.Severity.ToString(), count = g.Count() })
                .OrderBy(x => x.date)
                .ToListAsync(ct);

            return Results.Ok(new
            {
                totalActive,
                highPriority = high,
                criticalCount = critical,
                bySeverity,
                serviceAdvisories = advisories,
                lastRun,
                byService,
                trends,
                generatedAt = DateTimeOffset.UtcNow
            });
        });

        // ── New dashboard endpoints ────────────────────────────────────────────────

        // Secure Score trend (direct Graph call)
        app.MapGet("/api/dashboard/securescore", (
            IServiceProvider services, TenantGraphCredentials graphCreds, ILogger<Program> logger, CancellationToken ct) =>
            GraphSection.RunAsync(logger, graphCreds, services,
                new { currentScore = 0.0, maxScore = 100.0, percentage = 0.0, trend = Array.Empty<object>() }, "SecurityEvents.Read.All",
                async graph =>
            {
                // The 30 most recent daily scores are the first page. Following nextLink
                // would walk the tenant's whole score history for nothing.
                var items = await graph.GetSinglePageAsync("/v1.0/security/secureScores?$top=30", ct);
                if (items.Count == 0)
                    return new { currentScore = 0.0, maxScore = 100.0, percentage = 0.0, trend = Array.Empty<object>() };

                var latest = items[0];
                var currentScore = latest.TryGetProperty("currentScore", out var cs) && cs.ValueKind == JsonValueKind.Number ? cs.GetDouble() : 0;
                var maxScore = latest.TryGetProperty("maxScore", out var ms) && ms.ValueKind == JsonValueKind.Number ? ms.GetDouble() : 100;
                if (maxScore == 0) maxScore = 100;
                var percentage = Math.Round(currentScore / maxScore * 100, 1);

                var trend = items.Select(s =>
                {
                    var sc = s.TryGetProperty("currentScore", out var sv) && sv.ValueKind == JsonValueKind.Number ? sv.GetDouble() : 0;
                    var mx = s.TryGetProperty("maxScore", out var mv) && mv.ValueKind == JsonValueKind.Number ? mv.GetDouble() : 100;
                    var dt = Str(s, "createdDateTime");
                    return new { date = dt != null && dt.Length >= 10 ? dt[..10] : dt, score = sc, maxScore = mx == 0 ? 100 : mx };
                }).Where(x => x.date != null).OrderBy(x => x.date).ToList();

                return new { currentScore, maxScore, percentage, trend };
            }, ct));

        app.MapGet("/api/dashboard/trends", async (AppDbContext db, CancellationToken ct) =>
        {
            var cutoff = DateTimeOffset.UtcNow.AddDays(-90);
            var snapshots = await db.TrendSnapshots.AsNoTracking()
                .Where(t => t.CapturedAt >= cutoff)
                .OrderBy(t => t.CapturedAt)
                .Select(t => new
                {
                    t.Id,
                    CapturedAt = t.CapturedAt.ToString("o"),
                    t.RiskyUsersCount,
                    t.MfaCoveragePct,
                    t.NonCompliantDevicesCount,
                    t.CriticalAlertsCount,
                    t.HighAlertsCount,
                    t.SecureScorePct,
                    t.ComplianceIssuesCount
                })
                .ToListAsync(ct);

            return Results.Ok(snapshots);
        });

        // Identity summary: MFA from DB + guests & admin activity from Graph
        app.MapGet("/api/dashboard/identity", async (
            AppDbContext db, IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
        {
            // MFA stats from already-collected alerts
            var mfaAlerts = await db.SecurityAlerts.AsNoTracking()
                .Where(a => a.AlertType == "MfaStatus").ToListAsync(ct);
            var mfaRegistered = mfaAlerts.Count(a => a.IsResolved);
            var mfaTotal = mfaAlerts.Count;
            var mfaPct = mfaTotal > 0 ? Math.Round((double)mfaRegistered / mfaTotal * 100, 1) : 0.0;

            // Sign-in summary from DB
            var since24h = DateTimeOffset.UtcNow.AddHours(-24);
            var signInAlerts = await db.SecurityAlerts.AsNoTracking()
                .Where(a => (a.AlertType == "RiskySignIn" || a.AlertType == "FailedSignIn") && a.DetectedAt >= since24h)
                .ToListAsync(ct);
            var foreignSignIns = signInAlerts.Where(a => a.AlertType == "RiskySignIn")
                .OrderByDescending(a => a.DetectedAt).Take(5)
                .Select(a => new { title = a.Title, userPrincipalName = a.UserPrincipalName, detectedAt = a.DetectedAt })
                .ToList();

            // Risky users from DB
            var riskyUsers = await db.SecurityAlerts.AsNoTracking()
                .CountAsync(a => a.AlertType == "RiskyUser" && !a.IsResolved, ct);

            // Guest accounts and admin activity from Graph (best-effort, time-boxed).
            // These are live Graph calls; under throttling they could otherwise stack
            // up 15s retry backoffs and hang the whole request. Cap them so the page
            // always returns the (fast) DB-backed data within a few seconds.
            int guestTotal = 0;
            int guestInactive90d = 0;
            bool guestLicenseRequired = false;
            var guestDomains = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            var mfaMethods = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var staleAccountsList = new List<object>();

            object[] recentActivity = [];
            // Each Graph read below is best-effort, so one refusal does not blank the
            // card; but a part that could not be read is named here, not shown as zero.
            var notes = new List<string>();
            void Unread(string what, Exception ex, string permission)
            {
                app.Logger.LogWarning(ex, "Identity card: {What} could not be read", what);
                notes.Add($"{what} could not be read: " +
                    (GraphErrorHint.DescribeOrNull(ex.Message, permission) ?? "Microsoft Graph did not answer in time.").TrimEnd('.') + ".");
            }
            if (await graphCreds.IsConfiguredAsync(ct))
            {
                var graph = services.GetRequiredService<GraphApiClient>();
                using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
                budget.CancelAfter(TimeSpan.FromSeconds(15));
                var gct = budget.Token;

                try
                {
                    // Without P1/P2 Microsoft refuses the whole request when signInActivity is selected,
                    // so that refusal is the licence signal. A guest who has never signed in simply has
                    // no signInActivity, which says nothing about the licence.
                    IReadOnlyList<JsonElement> guests;
                    try
                    {
                        guests = await graph.GetCollectionAsync(GuestSignInActivity.WithActivityPath, gct);
                    }
                    catch (HttpRequestException ex) when (GuestSignInActivity.NeedsPremium(ex.Message))
                    {
                        guestLicenseRequired = true;
                        guests = await graph.GetCollectionAsync(GuestSignInActivity.WithoutActivityPath, gct);
                    }
                    guestTotal = guests.Count;

                    var threshold90 = DateTimeOffset.UtcNow.AddDays(-90);
                    foreach (var guest in guests)
                    {
                        var upn = Str(guest, "userPrincipalName");
                        var mail = Str(guest, "mail");
                        // The guest's own domain, not the host tenant after #EXT#.
                        var domain = GuestDomains.Of(mail, upn);
                        if (domain != null) guestDomains[domain] = guestDomains.GetValueOrDefault(domain) + 1;

                        DateTimeOffset? lastSignIn = null;
                        if (guest.TryGetProperty("signInActivity", out var sia) && sia.ValueKind == JsonValueKind.Object &&
                            sia.TryGetProperty("lastSignInDateTime", out var lsd) && lsd.ValueKind == JsonValueKind.String &&
                            DateTimeOffset.TryParse(lsd.GetString(), out var dt))
                        {
                            lastSignIn = dt;
                        }

                        // No date means they have never signed in, or the tenant has no P1/P2 (licence message shown).
                        if (lastSignIn == null || lastSignIn < threshold90)
                        {
                            guestInactive90d++;
                        }
                    }
                }
                catch (Exception ex) when (!ct.IsCancellationRequested) { Unread("Guest accounts", ex, "Directory.Read.All"); }

                try
                {
                    // MFA Methods Breakdown
                    var regDetails = await graph.GetCollectionAsync(
                        "/v1.0/reports/authenticationMethods/userRegistrationDetails", gct);
                    foreach (var user in regDetails)
                    {
                        if (user.TryGetProperty("methodsRegistered", out var methods) && methods.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var method in methods.EnumerateArray())
                            {
                                var methodStr = method.GetString();
                                if (!string.IsNullOrEmpty(methodStr))
                                {
                                    mfaMethods[methodStr] = mfaMethods.GetValueOrDefault(methodStr) + 1;
                                }
                            }
                        }
                    }
                }
                catch (Exception ex) when (!ct.IsCancellationRequested) { Unread("MFA methods", ex, "Reports.Read.All"); }

                try
                {
                    // Stale Accounts (Internal users, enabled, no sign in > 90 days)
                    var users = await graph.GetCollectionAsync(
                        "/v1.0/users?$filter=userType eq 'Member' and accountEnabled eq true&$select=id,displayName,userPrincipalName,signInActivity&$top=200", gct);
                    var threshold90 = DateTimeOffset.UtcNow.AddDays(-90);
                    
                    var allStale = new List<(string upn, string name, DateTimeOffset? lastSignIn, int days)>();
                    foreach (var user in users)
                    {
                        var upn = Str(user, "userPrincipalName");
                        var name = Str(user, "displayName");
                        
                        DateTimeOffset? lastSignIn = null;
                        if (user.TryGetProperty("signInActivity", out var sia) && sia.ValueKind == JsonValueKind.Object &&
                            sia.TryGetProperty("lastSignInDateTime", out var lsd) && lsd.ValueKind == JsonValueKind.String &&
                            DateTimeOffset.TryParse(lsd.GetString(), out var dt))
                        {
                            lastSignIn = dt;
                        }

                        if (lastSignIn == null || lastSignIn < threshold90)
                        {
                            var daysSince = lastSignIn.HasValue ? (int)(DateTimeOffset.UtcNow - lastSignIn.Value).TotalDays : 999;
                            if (upn != null && name != null)
                            {
                                allStale.Add((upn, name, lastSignIn, daysSince));
                            }
                        }
                    }
                    
                    staleAccountsList = allStale.OrderByDescending(x => x.days).Take(10)
                        .Select(x => (object)new { upn = x.upn, displayName = x.name, lastSignIn = x.lastSignIn, daysSince = x.days == 999 ? -1 : x.days })
                        .ToList();
                }
                catch (Exception ex) when (!ct.IsCancellationRequested) { Unread("Stale accounts", ex, "AuditLog.Read.All"); }

                try
                {
                    // Single page only — we want the latest 10, not the entire audit
                    // history. GetCollectionAsync would follow @odata.nextLink through
                    // every page (thousands of records).
                    var audits = await graph.GetSinglePageAsync(
                        "/v1.0/auditLogs/directoryAudits?$top=10&$orderby=activityDateTime desc", gct);
                    recentActivity = audits.Select(a => (object)new
                    {
                        activityDateTime = Str(a, "activityDateTime"),
                        activityDisplayName = Str(a, "activityDisplayName"),
                        initiatedByUser = Str(a, "initiatedBy", "user", "userPrincipalName"),
                        result = Str(a, "result")
                    }).ToArray();
                }
                catch (Exception ex) when (!ct.IsCancellationRequested) { Unread("Recent admin activity", ex, "AuditLog.Read.All"); }

                if (graph.IncompleteReads.Count > 0) notes.Add(GraphSection.PartialNote);
            }

            int totalMfaMethods = mfaMethods.Values.Sum();
            var friendlyMfaMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                { "microsoftAuthenticatorPush", "Microsoft Authenticator" },
                { "mobilePhone", "Phone/SMS" },
                { "email", "Email" },
                { "fido2", "FIDO2 / Security Key" },
                { "softwareOath", "OATH Token (App)" },
                { "windowsHelloForBusiness", "Windows Hello" },
                { "softwareOneTimePasscode", "Authenticator app code" }
            };

            var mfaMethodsBreakdown = mfaMethods.Select(kv => new
            {
                method = friendlyMfaMap.TryGetValue(kv.Key, out var friendly) ? friendly : kv.Key,
                count = kv.Value,
                pct = totalMfaMethods > 0 ? Math.Round((double)kv.Value / totalMfaMethods * 100, 1) : 0
            }).OrderByDescending(x => x.count).ToList();

            var guestDomainsList = guestDomains.Select(kv => new { domain = kv.Key, count = kv.Value })
                                               .OrderByDescending(x => x.count).Take(10).ToList();

            return Results.Ok(new
            {
                configured = true,
                mfa = new { registered = mfaRegistered, total = mfaTotal, percentage = mfaPct },
                guests = new { total = guestTotal, active = guestLicenseRequired ? guestTotal : guestTotal - guestInactive90d, inactive90d = guestInactive90d, licenseRequired = guestLicenseRequired, domains = guestDomainsList },
                mfaMethods = mfaMethodsBreakdown,
                staleAccounts = staleAccountsList,
                riskyUsers,
                signIns = new
                {
                    total = signInAlerts.Count,
                    failed = signInAlerts.Count(a => a.AlertType == "FailedSignIn"),
                    risky = signInAlerts.Count(a => a.AlertType == "RiskySignIn"),
                    foreign = foreignSignIns.Count
                },
                foreignSignIns,
                recentAdminActivity = recentActivity,
                notes,
            });
        });

        // Device compliance summary from DB
        app.MapGet("/api/dashboard/devices", async (
            AppDbContext db, IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
        {
            var deviceAlerts = await db.SecurityAlerts.AsNoTracking()
                .Where(a => a.Service == M365ServiceArea.Intune && !a.IsResolved).ToListAsync(ct);

            var nonCompliant = deviceAlerts.Count(a => a.AlertType == "NonCompliantDevice");
            var notCheckedIn = deviceAlerts.Count(a => a.AlertType == "DeviceNotCheckedIn");

            // Total managed devices comes from Graph. When it cannot be read the total
            // and the compliance percentage are null: there is no honest default.
            int? totalDevices = null;
            var osBuckets = new List<object>();
            var notes = new List<string>();
            if (await graphCreds.IsConfiguredAsync(ct))
            {
                try
                {
                    var graph = services.GetRequiredService<GraphApiClient>();
                    var read = await graph.ReadCollectionAsync(
                        "/v1.0/deviceManagement/managedDevices?$select=id,operatingSystem,osVersion&$top=500", ct);
                    var all = read.Items;
                    if (read.Complete) totalDevices = all.Count;
                    else notes.Add(GraphSection.PartialNote);

                    var buckets = new Dictionary<(string os, string version), int>();
                    foreach (var d in all)
                    {
                        var os = Str(d, "operatingSystem") ?? "Unknown";
                        var version = Str(d, "osVersion") ?? "Unknown";
                        
                        if (os.Contains("Windows", StringComparison.OrdinalIgnoreCase)) os = "Windows";
                        else if (os.Contains("Mac", StringComparison.OrdinalIgnoreCase)) os = "macOS";
                        else if (os.Contains("iOS", StringComparison.OrdinalIgnoreCase) || os.Contains("iPad", StringComparison.OrdinalIgnoreCase)) os = "iOS";
                        else if (os.Contains("Android", StringComparison.OrdinalIgnoreCase)) os = "Android";
                        else if (os.Contains("Linux", StringComparison.OrdinalIgnoreCase)) os = "Linux";
                        
                        var key = (os, version);
                        buckets[key] = buckets.GetValueOrDefault(key) + 1;
                    }
                    
                    osBuckets = buckets.Select(kv => (object)new { os = kv.Key.os, version = kv.Key.version, count = kv.Value })
                                       .OrderByDescending(x => ((dynamic)x).count).ToList();
                }
                catch (Exception ex) when (!ct.IsCancellationRequested)
                {
                    app.Logger.LogWarning(ex, "Devices card: managed devices could not be read");
                    notes.Add("The total number of managed devices could not be read: " +
                        (GraphErrorHint.DescribeOrNull(ex.Message, "DeviceManagementManagedDevices.Read.All") ?? "Microsoft Graph did not answer in time.").TrimEnd('.') + ".");
                }
            }

            var nonCompliantDevices = deviceAlerts
                .Where(a => a.AlertType == "NonCompliantDevice")
                .OrderByDescending(a => a.LastUpdatedAt).Take(5)
                .Select(a => new { a.DeviceName, a.UserPrincipalName, a.Description, a.LastUpdatedAt })
                .ToList();

            double? compliancePct = totalDevices is > 0 and var total && total >= nonCompliant
                ? Math.Round((double)(total - nonCompliant) / total * 100, 1) : null;

            return Results.Ok(new { nonCompliant, notCheckedIn, totalDevices, compliancePct, nonCompliantDevices, osBuckets, notes });
        });

        // Service health summary from DB
        app.MapGet("/api/dashboard/servicehealth", async (AppDbContext db, CancellationToken ct) =>
        {
            var issues = await db.SecurityAlerts.AsNoTracking()
                .Where(a => a.Service == M365ServiceArea.ServiceHealth && !a.IsResolved)
                .OrderByDescending(a => a.DetectedAt).ToListAsync(ct);

            return Results.Ok(new
            {
                total = issues.Count,
                issues = issues.Select(i => new
                {
                    // Lets the queue open the stored alert, and spot the same Microsoft issue raised as a mail-flow alert.
                    id = i.Id,
                    externalId = i.ExternalId,
                    title = i.Title,
                    description = i.Description,
                    severity = i.Severity.ToString(),
                    detectedAt = i.DetectedAt,
                    portalUrl = i.PortalUrl
                })
            });
        });

        // ── Enterprise feature endpoints ──────────────────────────────────────────────

        // License usage (subscribedSkus)
        app.MapGet("/api/dashboard/licenses", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { skus = Array.Empty<object>(), totalPurchased = 0, totalConsumed = 0 }, null,
                async graph =>
            {
                var skus = await graph.GetCollectionAsync("/v1.0/subscribedSkus", ct);
                var result = skus.Select(s =>
                {
                    var name = Str(s, "skuPartNumber") ?? "Unknown";
                    var consumed = Int(s, "consumedUnits") ?? 0;
                    var purchased = Int(s, "prepaidUnits", "enabled") ?? 0;
                    return new { name, consumed, purchased, available = Math.Max(0, purchased - consumed) };
                }).Where(s => s.purchased > 0).ToList();
                // Free and self-service grants (1,000,000 or 10,000 seats) are listed apart, out of the totals and the waste.
                var bought = result.Where(s => !LicenseSkus.IsFree(s.name, s.purchased, s.consumed)).ToList();
                var free = result.Where(s => LicenseSkus.IsFree(s.name, s.purchased, s.consumed)).Select(s => new { s.name, s.consumed }).ToList();
                return new { skus = bought, totalPurchased = bought.Sum(s => s.purchased), totalConsumed = bought.Sum(s => s.consumed), freeSkus = free };
            }, ct));

        // Microsoft 365 Copilot usage (beta usage report, Reports.Read.All) and seats (subscribedSkus).
        // Users only appear in the report once they hold a Copilot licence.
        app.MapGet("/api/dashboard/copilot", async (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
        {
            if (!await graphCreds.IsConfiguredAsync(ct))
                return Results.Ok(new { configured = false });
            try
            {
                var read = await CopilotUsageReader.ReadAsync(services.GetRequiredService<GraphApiClient>(), DateTimeOffset.UtcNow, app.Logger, ct);
                var s = read.Summary;
                return Results.Ok(new
                {
                    configured = true,
                    partial = read.Partial,
                    seatsError = read.SeatsError,
                    s.ReportRefreshDate, s.LicensedUsers, s.Active, s.Inactive, s.NeverUsed,
                    s.Seats, s.AssignedSeats, s.UnusedSeats, s.Skus, s.NamesConcealed, s.Apps, s.Users,
                    activeDays = CopilotUsageSummary.ActiveDays,
                });
            }
            catch (Exception ex)
            {
                app.Logger.LogError(ex, "Dashboard endpoint error");
                // Microsoft changes these reports; when we don't recognise the failure, its own
                // sentence beats "check the server logs".
                var error = GraphErrorHint.DescribeOrNull(ex.Message, "Reports.Read.All")
                    ?? (GraphErrorHint.GraphMessageOrNull(ex.Message) is { } said ? $"Microsoft Graph said: {said}" : null)
                    ?? "An error occurred. Check server logs for details.";
                return Results.Ok(new { configured = true, error });
            }
        });

        // Inactive users (last sign-in > 90 days)
        app.MapGet("/api/dashboard/inactive-users", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { inactive90Count = 0, neverSignedInCount = 0, totalUsers = 0, inactive90 = Array.Empty<object>(), neverSignedIn = Array.Empty<object>() }, null,
                async graph =>
            {
                var users = await graph.GetCollectionAsync(
                    "/v1.0/users?$select=id,displayName,userPrincipalName,signInActivity,accountEnabled,assignedLicenses&$top=200", ct);
                var threshold90 = DateTimeOffset.UtcNow.AddDays(-90);
                var result = users.Select(u =>
                {
                    var upn = Str(u, "userPrincipalName");
                    var name = Str(u, "displayName");
                    var enabled = Get(u, "accountEnabled") is not { ValueKind: JsonValueKind.False };
                    DateTimeOffset? lastSignIn = null;
                    if (u.TryGetProperty("signInActivity", out var sia) && sia.ValueKind == JsonValueKind.Object &&
                        sia.TryGetProperty("lastSignInDateTime", out var lsd) && lsd.ValueKind == JsonValueKind.String &&
                        DateTimeOffset.TryParse(lsd.GetString(), out var dt)) lastSignIn = dt;
                    var hasLicense = u.TryGetProperty("assignedLicenses", out var al) && al.ValueKind == JsonValueKind.Array && al.GetArrayLength() > 0;
                    var daysSince = lastSignIn.HasValue ? (int)(DateTimeOffset.UtcNow - lastSignIn.Value).TotalDays : -1;
                    return new { upn, name, enabled, lastSignIn, hasLicense, daysSince };
                }).Where(u => u.upn != null && !u.upn.Contains("#EXT#") && u.enabled).ToList();

                var inactive90 = result.Where(u => u.lastSignIn == null || u.lastSignIn < threshold90).OrderBy(u => u.lastSignIn).Take(20).ToList();
                var neverSignedIn = result.Where(u => u.lastSignIn == null).Take(20).ToList();
                return new { inactive90Count = inactive90.Count, neverSignedInCount = neverSignedIn.Count, totalUsers = result.Count, inactive90, neverSignedIn };
            }, ct));

        // Password expiry
        app.MapGet("/api/dashboard/password-expiry", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { expiringSoonCount = 0, expiredCount = 0, neverExpiresCount = 0, totalUsers = 0, expiringSoon = Array.Empty<object>(), expired = Array.Empty<object>(), neverExpire = Array.Empty<object>() }, null,
                async graph =>
            {
                var users = await graph.GetCollectionAsync(
                    "/v1.0/users?$select=id,displayName,userPrincipalName,passwordPolicies,lastPasswordChangeDateTime,accountEnabled&$top=200", ct);
                var now = DateTimeOffset.UtcNow;
                var result = users.Select(u =>
                {
                    var upn = Str(u, "userPrincipalName");
                    var name = Str(u, "displayName");
                    var enabled = Get(u, "accountEnabled") is not { ValueKind: JsonValueKind.False };
                    var policies = Str(u, "passwordPolicies");
                    var neverExpires = policies != null && policies.Contains("DisablePasswordExpiration");
                    DateTimeOffset? lastChanged = null;
                    if (u.TryGetProperty("lastPasswordChangeDateTime", out var lcd) && lcd.ValueKind == JsonValueKind.String &&
                        DateTimeOffset.TryParse(lcd.GetString(), out var dt)) lastChanged = dt;
                    var daysSinceChange = lastChanged.HasValue ? (int)(now - lastChanged.Value).TotalDays : -1;
                    var daysUntilExpiry = neverExpires || daysSinceChange < 0 ? -1 : 90 - daysSinceChange;
                    return new { upn, name, enabled, neverExpires, lastChanged, daysSinceChange, daysUntilExpiry };
                }).Where(u => u.upn != null && !u.upn.Contains("#EXT#") && u.enabled).ToList();

                var expiringSoon = result.Where(u => !u.neverExpires && u.daysUntilExpiry >= 0 && u.daysUntilExpiry <= 14).OrderBy(u => u.daysUntilExpiry).Take(20).ToList();
                var expired = result.Where(u => !u.neverExpires && u.daysUntilExpiry < 0 && u.lastChanged.HasValue).Take(20).ToList();
                var neverExpire = result.Where(u => u.neverExpires).Take(10).ToList();
                return new { expiringSoonCount = expiringSoon.Count, expiredCount = expired.Count, neverExpiresCount = neverExpire.Count, totalUsers = result.Count, expiringSoon, expired, neverExpire };
            }, ct));

        // Conditional Access policies
        app.MapGet("/api/dashboard/conditional-access", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { enabled = 0, disabled = 0, reportOnly = 0, policies = Array.Empty<object>() }, "Policy.Read.All",
                async graph =>
            {
                var policies = await graph.GetCollectionAsync("/v1.0/identity/conditionalAccess/policies", ct);
                // Users, groups, roles and guests; apps, a user action or an auth context; built-in controls,
                // an authentication strength and the session controls that are on.
                var result = policies.Select(p =>
                {
                    var v = ConditionalAccessSummary.Summarize(p);
                    return new { name = v.Name, state = v.State, inclUsers = v.InclUsers, exclUsers = v.ExclUsers, apps = v.Apps, controls = v.Controls };
                }).ToList();
                return new { enabled = result.Count(p => p.state == "enabled"), disabled = result.Count(p => p.state == "disabled"), reportOnly = result.Count(p => p.state == "enabledForReportingButNotEnforced"), policies = result };
            }, ct));

        // Conditional Access gap analysis — coverage holes across the CA policy set.
        app.MapGet("/api/dashboard/ca-gaps", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { policyCount = 0, findings = Array.Empty<object>() }, "Policy.Read.All",
                async graph =>
            {
                var raw = await graph.GetCollectionAsync("/v1.0/identity/conditionalAccess/policies", ct);
                var views = raw.Select(ConditionalAccessGapAnalyzer.Parse).ToList();
                var findings = ConditionalAccessGapAnalyzer.Analyze(views);
                return new
                {
                    policyCount = views.Count,
                    enabledCount = views.Count(v => string.Equals(v.State, "enabled", StringComparison.OrdinalIgnoreCase)),
                    findings,
                };
            }, ct)).RequireAuthorization("RequireAnalyst");

        // SharePoint/OneDrive external-sharing posture (tenant settings analysis).
        app.MapGet("/api/dashboard/sharing-posture", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { findings = Array.Empty<object>() }, "SharePointTenantSettings.Read.All",
                async graph =>
            {
                var items = await graph.GetCollectionAsync("/v1.0/admin/sharepoint/settings", ct);
                if (items.Count == 0)
                    return new { error = "SharePoint settings returned no data.", findings = Array.Empty<object>() };
                var view = SharingPostureAnalyzer.Parse(items[0]);
                var findings = SharingPostureAnalyzer.Analyze(view);
                return new
                {
                    sharingCapability = view.SharingCapability,
                    oneDriveSharingCapability = view.OneDriveSharingCapability,
                    defaultLinkType = view.DefaultSharingLinkType,
                    findings,
                };
            }, ct)).RequireAuthorization("RequireAnalyst");

        // Sign-in locations
        app.MapGet("/api/dashboard/signin-locations", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, countries = 0, failures = 0, byCountry = Array.Empty<object>(), recent = Array.Empty<object>() }, "AuditLog.Read.All",
                async graph =>
            {
                // Single page only — the latest 100 sign-ins for the location map.
                // GetCollectionAsync would paginate through the entire sign-in history.
                var signIns = await graph.GetSinglePageAsync(
                    "/v1.0/auditLogs/signIns?$top=100&$select=location,userPrincipalName,createdDateTime,status,appDisplayName&$orderby=createdDateTime desc", ct);
                var result = signIns.Select(s =>
                {
                    var upn = Str(s, "userPrincipalName");
                    var appName = Str(s, "appDisplayName");
                    var created = Str(s, "createdDateTime");
                    var city = Str(s, "location", "city");
                    var country = Str(s, "location", "countryOrRegion");
                    var success = s.TryGetProperty("status", out var st) && st.ValueKind == JsonValueKind.Object &&
                                  st.TryGetProperty("errorCode", out var ec) && ec.ValueKind == JsonValueKind.Number && ec.GetInt32() == 0;
                    return new { upn, app = appName, created, city, country, success };
                }).ToList();
                var byCountry = result.Where(s => s.country != null)
                    .GroupBy(s => s.country!)
                    .Select(g => new { country = g.Key, count = g.Count(), failures = g.Count(s => !s.success) })
                    .OrderByDescending(g => g.count).Take(15).ToList();
                return new { total = result.Count, countries = byCountry.Count, failures = result.Count(s => !s.success), byCountry, recent = result.Take(20).ToList() };
            }, ct));

        // Unified Defender alerts (alerts_v2 — all products)
        app.MapGet("/api/dashboard/defender-alerts", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, bySeverity = new Dictionary<string, int>(), bySource = new Dictionary<string, int>(), alerts = Array.Empty<object>() }, "SecurityAlert.Read.All",
                async graph =>
            {
                var items = await graph.GetCollectionAsync(
                    "/v1.0/security/alerts_v2?$top=100&$filter=status ne 'resolved'&$orderby=createdDateTime desc", ct);

                var alerts = items.Select(a =>
                {
                    var r = AlertV2Row.From(a);
                    return new
                    {
                        id = r.Id, title = r.Title, description = r.Description, severity = r.Severity, status = r.Status,
                        classification = JsonRead.Str(a, "classification"),
                        serviceSource = r.ServiceSource,
                        detectionSource = JsonRead.Str(a, "detectionSource"),
                        category = r.Category, createdDateTime = r.CreatedDateTime,
                        lastUpdateDateTime = JsonRead.Str(a, "lastUpdateDateTime"),
                        assignedTo = JsonRead.Str(a, "assignedTo"),
                        alertWebUrl = r.AlertWebUrl,
                        incidentId = JsonRead.Str(a, "incidentId"),
                        mitreTechniques = r.MitreTechniques,
                        recommendedActions = JsonRead.Str(a, "recommendedActions"),
                        actorDisplayName = JsonRead.Str(a, "actorDisplayName"),
                        threatDisplayName = JsonRead.Str(a, "threatDisplayName"),
                    };
                }).ToList();

                var bySeverity = alerts.GroupBy(a => a.severity).ToDictionary(g => g.Key, g => g.Count());
                var bySource = alerts.GroupBy(a => a.serviceSource ?? "unknown").ToDictionary(g => g.Key, g => g.Count());
                return new { total = alerts.Count, bySeverity, bySource, alerts };
            }, ct));

        // Security incidents (grouped correlated alerts)
        app.MapGet("/api/dashboard/security-incidents", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, bySeverity = new Dictionary<string, int>(), incidents = Array.Empty<object>() }, "SecurityIncident.Read.All",
                async graph =>
            {
                var items = await graph.GetCollectionAsync(
                    "/v1.0/security/incidents?$top=50&$filter=status eq 'active'&$expand=alerts&$orderby=createdDateTime desc", ct);

                var trend = new Dictionary<string, int>();
                var mitre = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

                var incidents = items.Select(i => {
                    var id = Str(i, "id");
                    var displayName = Str(i, "displayName");
                    var severity = Str(i, "severity") ?? "unknown";
                    var status = Str(i, "status") ?? "unknown";
                    var classification = Str(i, "classification");
                    var createdDateTime = Str(i, "createdDateTime");
                    var lastUpdateDateTime = Str(i, "lastUpdateDateTime");
                    var assignedTo = Str(i, "assignedTo");
                    var incidentWebUrl = Str(i, "incidentWebUrl");
                    var customTags = i.TryGetProperty("customTags", out var tags) && tags.ValueKind == JsonValueKind.Array
                        ? tags.EnumerateArray().Select(x => x.GetString()).OfType<string>().ToArray()
                        : Array.Empty<string>();
                    var description = Str(i, "description");
                    var recommendedActions = Str(i, "recommendedActions");

                    if (DateTimeOffset.TryParse(createdDateTime, out var dt))
                    {
                        var dStr = dt.ToString("yyyy-MM-dd");
                        trend[dStr] = trend.GetValueOrDefault(dStr) + 1;
                    }

                    if (i.TryGetProperty("alerts", out var al) && al.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var alert in al.EnumerateArray())
                        {
                            if (alert.TryGetProperty("mitreTechniques", out var mt) && mt.ValueKind == JsonValueKind.Array)
                            {
                                foreach (var t in mt.EnumerateArray())
                                {
                                    var tStr = t.GetString();
                                    if (!string.IsNullOrEmpty(tStr)) mitre[tStr] = mitre.GetValueOrDefault(tStr) + 1;
                                }
                            }
                        }
                    }

                    return new {
                        id, displayName, severity, status, classification, createdDateTime, lastUpdateDateTime,
                        assignedTo, incidentWebUrl, customTags, description, recommendedActions
                    };
                }).ToList();

                var bySeverity = incidents.GroupBy(i => i.severity ?? "unknown").ToDictionary(g => g.Key, g => g.Count());
                
                var mitreList = mitre.Select(kv => new { technique = kv.Key, count = kv.Value })
                                     .OrderByDescending(x => x.count).Take(5).ToList();
                var trendList = trend.Select(kv => new { date = kv.Key, value = kv.Value })
                                     .OrderBy(x => x.date).ToList();

                return new { total = incidents.Count, bySeverity, incidents, mitre = mitreList, trend = trendList };
            }, ct));

        // Privileged roles
        app.MapGet("/api/dashboard/privileged-roles", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { roles = Array.Empty<object>(), totalPrivilegedUsers = 0 }, null,
                async graph =>
            {
                var highPriv = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
                {
                    "Global Administrator", "Security Administrator", "Compliance Administrator",
                    "SharePoint Administrator", "Exchange Administrator", "User Administrator",
                    "Privileged Role Administrator", "Global Reader", "Billing Administrator"
                };
                var directoryRoles = await graph.GetCollectionAsync("/v1.0/directoryRoles", ct);
                var roles = new List<object>();
                var unreadRoles = new List<string>();
                var totalPrivilegedUsers = 0;
                foreach (var role in directoryRoles)
                {
                    var roleName = Str(role, "displayName");
                    if (roleName == null || !highPriv.Contains(roleName)) continue;
                    var roleId = Str(role, "id");
                    var members = new List<object>();
                    try
                    {
                        if (roleId != null)
                        {
                            var memberItems = await graph.GetCollectionAsync($"/v1.0/directoryRoles/{roleId}/members?$select=displayName,userPrincipalName", ct);
                            members = memberItems.Select(m => (object)new
                            {
                                displayName = Str(m, "displayName"),
                                userPrincipalName = Str(m, "userPrincipalName")
                            }).ToList();
                        }
                    }
                    // One role failing must not hide the others, but its members are
                    // unknown, not none: say so rather than show the role as empty.
                    catch (Exception ex) when (!ct.IsCancellationRequested)
                    {
                        app.Logger.LogWarning(ex, "Members of directory role {Role} could not be read", roleName);
                        unreadRoles.Add(roleName);
                        roles.Add(new { roleId, roleName, memberCount = (int?)null, members, membersUnread = true });
                        continue;
                    }
                    totalPrivilegedUsers += members.Count;
                    roles.Add(new { roleId, roleName, memberCount = (int?)members.Count, members, membersUnread = false });
                }
                var notes = unreadRoles.Count == 0 ? [] : new[]
                {
                    $"Members of {string.Join(", ", unreadRoles)} could not be read, so the total leaves them out. Refresh to try again.",
                };
                return new { roles, totalPrivilegedUsers, notes };
            }, ct));

        // DLP alerts
        app.MapGet("/api/dashboard/dlp-alerts", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, alerts = Array.Empty<object>() }, "SecurityAlert.Read.All",
                async graph =>
            {
                var alerts = await AlertV2Row.QueryAsync(graph, "category eq 'DataLossPrevention'", ct);
                var bySeverity = AlertV2Row.CountBy(alerts, a => a.Severity);
                var bySource = AlertV2Row.CountBy(alerts, a => a.ServiceSource);
                return new { total = alerts.Count, bySeverity, bySource, alerts };
            }, ct));

        // MDE vulnerabilities / endpoint alerts
        app.MapGet("/api/dashboard/mde-vulnerabilities", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, alerts = Array.Empty<object>() }, "SecurityAlert.Read.All",
                async graph =>
            {
                var alerts = await AlertV2Row.QueryAsync(graph, "serviceSource eq 'microsoftDefenderForEndpoint'", ct);
                var bySeverity = AlertV2Row.CountBy(alerts, a => a.Severity);
                var byCategory = AlertV2Row.CountBy(alerts, a => a.Category);
                return new { total = alerts.Count, bySeverity, byCategory, alerts };
            }, ct));

        // PIM role activations
        app.MapGet("/api/dashboard/pim", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, activations = Array.Empty<object>() }, null,
                async graph =>
            {
                // The principal expanded (without it no row had a name); role names from the role definitions.
                var items = await graph.GetCollectionAsync(PimAssignments.AssignmentsPath, ct);
                var definitions = await graph.GetCollectionAsync(PimAssignments.RoleDefinitionsPath, ct);
                var activations = PimAssignments.Project(items, definitions).Select(r => new
                {
                    id = r.Id,
                    action = "Assigned",
                    status = "Active",
                    createdDateTime = (string?)null,
                    justification = (string?)null,
                    principalDisplayName = r.PrincipalDisplayName,
                    principalUpn = r.PrincipalUpn,
                    roleName = r.RoleName
                }).ToList();
                return new { total = activations.Count, activations };
            }, ct));

        // Email protection (Defender for Office 365)
        app.MapGet("/api/dashboard/email-protection", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, alerts = Array.Empty<object>() }, "SecurityAlert.Read.All",
                async graph =>
            {
                var items = await graph.GetCollectionAsync(
                    "/v1.0/security/alerts_v2?$top=50&$filter=serviceSource eq 'microsoftDefenderForOffice365'&$orderby=createdDateTime desc", ct);
                var topTargetedUsers = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
                var trend = new Dictionary<string, int>();

                var alerts = items.Select(a => {
                    var r = AlertV2Row.From(a);

                    var upn = AlertV2Row.TargetedUser(a);

                    if (!string.IsNullOrEmpty(upn))
                    {
                        topTargetedUsers[upn] = topTargetedUsers.GetValueOrDefault(upn) + 1;
                    }

                    if (DateTimeOffset.TryParse(r.CreatedDateTime, out var dt))
                    {
                        var dStr = dt.ToString("yyyy-MM-dd");
                        trend[dStr] = trend.GetValueOrDefault(dStr) + 1;
                    }

                    return new
                    {
                        id = r.Id, title = r.Title, severity = r.Severity, status = r.Status, category = r.Category,
                        createdDateTime = r.CreatedDateTime, description = r.Description, alertWebUrl = r.AlertWebUrl,
                        userPrincipalName = upn,
                    };
                }).ToList();

                var byCategory = alerts.GroupBy(a => a.category ?? "unknown").ToDictionary(g => g.Key, g => g.Count());
                var bySeverity = alerts.GroupBy(a => a.severity).ToDictionary(g => g.Key, g => g.Count());
                
                var topUsersList = topTargetedUsers.Select(kv => new { user = kv.Key, count = kv.Value })
                                                   .OrderByDescending(x => x.count).Take(5).ToList();
                var trendList = trend.Select(kv => new { date = kv.Key, value = kv.Value })
                                     .OrderBy(x => x.date).ToList();

                return new { total = alerts.Count, byCategory, bySeverity, alerts, topTargetedUsers = topUsersList, trend = trendList };
            }, ct));

        // Purview sensitivity labels
        app.MapGet("/api/dashboard/purview", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { labelCount = 0, labels = Array.Empty<object>() }, "InformationProtectionPolicy.Read.All",
                async graph =>
            {
                var items = await graph.GetSinglePageAsync("/beta/security/informationProtection/sensitivityLabels", ct);
                var labels = items.Select(l => new
                {
                    id = Str(l, "id"),
                    name = Str(l, "name"),
                    description = Str(l, "description"),
                    color = Str(l, "color"),
                    sensitivity = l.TryGetProperty("sensitivity", out var s) && s.ValueKind == JsonValueKind.Number ? s.GetInt32() : 0,
                    isActive = l.TryGetProperty("isActive", out var ia) && (ia.ValueKind == JsonValueKind.True || ia.ValueKind == JsonValueKind.False) && ia.GetBoolean(),
                }).ToList();
                return new { labelCount = labels.Count, labels };
            }, ct));

        // MDI alerts (Defender for Identity — on-prem AD lateral movement, credential theft)
        app.MapGet("/api/dashboard/mdi-alerts", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, alerts = Array.Empty<object>() }, "SecurityAlert.Read.All",
                async graph =>
            {
                var alerts = await AlertV2Row.QueryAsync(graph, "serviceSource eq 'microsoftDefenderForIdentity'", ct);
                var bySeverity = AlertV2Row.CountBy(alerts, a => a.Severity);
                var byCategory = AlertV2Row.CountBy(alerts, a => a.Category);
                return new { total = alerts.Count, bySeverity, byCategory, alerts };
            }, ct));

        // MCAS alerts (Defender for Cloud Apps — SaaS anomalies, impossible travel, mass download)
        app.MapGet("/api/dashboard/mcas-alerts", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, alerts = Array.Empty<object>() }, "SecurityAlert.Read.All",
                async graph =>
            {
                var alerts = await AlertV2Row.QueryAsync(graph, "serviceSource eq 'microsoftDefenderForCloudApps'", ct);
                var bySeverity = AlertV2Row.CountBy(alerts, a => a.Severity);
                var byCategory = AlertV2Row.CountBy(alerts, a => a.Category);
                return new { total = alerts.Count, bySeverity, byCategory, alerts };
            }, ct));

        // Insider Risk Management (Purview IRM — data exfiltration, departing employees)
        app.MapGet("/api/dashboard/insider-risk", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, alerts = Array.Empty<object>() }, "SecurityAlert.Read.All",
                async graph =>
            {
                var items = await graph.GetSinglePageAsync(
                    $"/v1.0/security/alerts_v2?$top={AlertV2Row.InsiderRiskScanLimit}&$orderby=createdDateTime desc", ct, prefer: "include-unknown-enum-members");
                var (alerts, note) = AlertV2Row.PickInsiderRisk(items);
                var bySeverity = AlertV2Row.CountBy(alerts, a => a.Severity);
                return new { total = alerts.Count, bySeverity, alerts, note };
            }, ct));

        // Entra ID Risk Detections (25+ specific detection types: leaked creds, password spray, nation-state IPs)
        app.MapGet("/api/dashboard/risk-detections", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, detections = Array.Empty<object>() }, "IdentityRiskEvent.Read.All",
                async graph =>
            {
                var items = await graph.GetSinglePageAsync(
                    "/v1.0/identityProtection/riskDetections?$top=50", ct);
                var detections = items.Select(d =>
                {
                    var city = Str(d, "location", "city");
                    var country = Str(d, "location", "countryOrRegion");
                    return new
                    {
                        id = Str(d, "id"),
                        riskEventType = Str(d, "riskEventType"),
                        riskLevel = Str(d, "riskLevel") ?? "unknown",
                        riskState = Str(d, "riskState") ?? "unknown",
                        userDisplayName = Str(d, "userDisplayName"),
                        userPrincipalName = Str(d, "userPrincipalName"),
                        lastUpdatedDateTime = Str(d, "lastUpdatedDateTime"),
                        activityDateTime = Str(d, "activityDateTime"),
                        ipAddress = Str(d, "ipAddress"),
                        city, country
                    };
                }).ToList();
                var byType = detections.GroupBy(d => d.riskEventType ?? "unknown").ToDictionary(g => g.Key, g => g.Count());
                var byLevel = detections.GroupBy(d => d.riskLevel ?? "unknown").ToDictionary(g => g.Key, g => g.Count());
                return new { total = detections.Count, byType, byLevel, detections };
            }, ct));

        // MDI Identity Sensor Health Issues (requires IdentityBaseline.Read.All)
        app.MapGet("/api/dashboard/identity-health", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, issues = Array.Empty<object>() }, "SecurityIdentitiesHealth.Read.All",
                async graph =>
            {
                var items = await graph.GetCollectionAsync("/v1.0/security/identities/healthIssues", ct);
                var issues = items.Select(i => new
                {
                    id = Str(i, "id"),
                    displayName = Str(i, "displayName"),
                    issueType = Str(i, "issueType"),
                    severity = Str(i, "severity") ?? "unknown",
                    status = Str(i, "status") ?? "unknown",
                    description = Str(i, "description"),
                    recommendations = Str(i, "recommendations"),
                    createdDateTime = Str(i, "createdDateTime"),
                    domainNames = i.TryGetProperty("domainNames", out var dn) && dn.ValueKind == JsonValueKind.Array
                        ? dn.EnumerateArray().Select(x => x.GetString()).OfType<string>().ToArray()
                        : Array.Empty<string>(),
                    sensorDNSNames = i.TryGetProperty("sensorDNSNames", out var sdn) && sdn.ValueKind == JsonValueKind.Array
                        ? sdn.EnumerateArray().Select(x => x.GetString()).OfType<string>().ToArray()
                        : Array.Empty<string>(),
                }).ToList();
                var bySeverity = issues.GroupBy(i => i.severity ?? "unknown").ToDictionary(g => g.Key, g => g.Count());
                return new { total = issues.Count, bySeverity, issues };
            }, ct));

        // Attack Simulation & Training (requires AttackSimulation.ReadWrite.All)
        app.MapGet("/api/dashboard/attack-simulation", (
            IServiceProvider services, TenantGraphCredentials graphCreds, CancellationToken ct) =>
            GraphSection.RunAsync(app.Logger, graphCreds, services,
                new { total = 0, simulations = Array.Empty<object>() }, null,
                async graph =>
            {
                var items = await graph.GetCollectionAsync(
                    "/v1.0/security/attackSimulation/simulations?$top=20", ct);
                var simulations = items.Select(s =>
                {
                    int targeted = 0, clicked = 0, didNotClick = 0; double compromisedRate = 0;
                    if (s.TryGetProperty("report", out var rpt) && rpt.ValueKind == JsonValueKind.Object)
                    {
                        if (rpt.TryGetProperty("numberOfUsersTargeted", out var nut) && nut.ValueKind == JsonValueKind.Number) targeted = nut.GetInt32();
                        if (rpt.TryGetProperty("simulationEventsContent", out var sec) && sec.ValueKind == JsonValueKind.Object)
                        {
                            if (sec.TryGetProperty("compromisedRate", out var cr2) && cr2.ValueKind == JsonValueKind.Number) compromisedRate = cr2.GetDouble();
                            if (sec.TryGetProperty("clickedPhishingLinkCount", out var cpl) && cpl.ValueKind == JsonValueKind.Number) clicked = cpl.GetInt32();
                            if (sec.TryGetProperty("didNotClickLinkCount", out var dnc) && dnc.ValueKind == JsonValueKind.Number) didNotClick = dnc.GetInt32();
                        }
                    }
                    return new
                    {
                        id = Str(s, "id"),
                        displayName = Str(s, "displayName"),
                        attackType = Str(s, "attackType"),
                        status = Str(s, "status") ?? "unknown",
                        createdDateTime = Str(s, "createdDateTime"),
                        completionDateTime = Str(s, "completionDateTime"),
                        numberOfUsersTargeted = targeted,
                        compromisedRate,
                        clickedPhishingLinkCount = clicked,
                        didNotClickLinkCount = didNotClick,
                    };
                }).ToList();
                var totalTargeted = simulations.Sum(s => s.numberOfUsersTargeted);
                var avgCompromiseRate = simulations.Count > 0
                    ? Math.Round(simulations.Average(s => s.compromisedRate), 1) : 0.0;
                return new { total = simulations.Count, totalTargeted, avgCompromiseRate, simulations };
            }, ct));

        app.MapGet("/api/recommendations", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await RecommendationsEngine.GetRecommendationsAsync(db, ct)));
    }
}
