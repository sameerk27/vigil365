using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;

namespace M365SecurityDashboard.Api.Endpoints;

/// <summary>Admin-only endpoints: in-app user management and the tamper-evident audit log.</summary>
public static class AdminEndpoints
{
    public static void MapAdminEndpoints(this WebApplication app)
    {
        // ── User management (Admin only) ─────────────────────────────────────────────────
        // Roles are managed entirely in-app — no Entra App Roles, no Graph write permission.
        app.MapGet("/api/admin/users", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.AppUsers.OrderBy(u => u.Email).ToListAsync(ct)))
            .RequireAuthorization("RequireAdmin");

        // Pre-provision (invite) a user by email + role before they ever sign in.
        // LastSeenAt = DateTimeOffset.MinValue marks "invited, not yet signed in".
        app.MapPost("/api/admin/users", async (
            AddUserRequest input, AppDbContext db, NotificationSender sender, AuditLogger audit, IConfiguration config, CancellationToken ct) =>
        {
            var email = (input.Email ?? "").Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(email) || !new System.ComponentModel.DataAnnotations.EmailAddressAttribute().IsValid(email))
                return Results.BadRequest(new { error = "A valid email address is required." });

            if (!AppRoles.IsValid(input.Role))
                return Results.BadRequest(new { error = "Invalid role. Must be Admin, Analyst, or Viewer." });

            if (await db.AppUsers.AnyAsync(u => u.Email == email, ct))
                return Results.Conflict(new { error = $"A user with email '{email}' already exists." });

            var user = new AppUser
            {
                Email = email,
                DisplayName = string.IsNullOrWhiteSpace(input.DisplayName) ? null : input.DisplayName.Trim(),
                Role = input.Role,
                CreatedAt = DateTimeOffset.UtcNow,
                LastSeenAt = DateTimeOffset.MinValue
            };
            db.AppUsers.Add(user);
            await db.SaveChangesAsync(ct);
            await audit.WriteMspAsync("user.add", "user", email, $"added with role {user.Role}", ct);

            string? inviteError = null;
            if (input.SendInvite)
            {
                var cfg = await db.InstallSettingsAsync(ct) ?? new NotificationSettings { Id = 1 };
                var url = config["Auth:RedirectUri"] ?? "http://localhost:5000";
                var (ok, error) = await sender.SendInviteEmailAsync(cfg, email, user.Role, url, ct);
                if (!ok) inviteError = error;
            }
            return Results.Ok(new { user, inviteSent = input.SendInvite && inviteError is null, inviteError });
        }).RequireAuthorization("RequireAdmin");

        // (Re)send the access-notification email to a pre-provisioned/existing user.
        app.MapPost("/api/admin/users/{email}/invite", async (
            string email, AppDbContext db, NotificationSender sender, AuditLogger audit, IConfiguration config, CancellationToken ct) =>
        {
            email = email.Trim().ToLowerInvariant();
            var user = await db.AppUsers.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (user is null) return Results.NotFound();

            var cfg = await db.InstallSettingsAsync(ct) ?? new NotificationSettings { Id = 1 };
            var url = config["Auth:RedirectUri"] ?? "http://localhost:5000";
            var (ok, error) = await sender.SendInviteEmailAsync(cfg, email, user.Role, url, ct);
            if (ok) await audit.WriteMspAsync("user.invite", "user", email, "invite email sent", ct);
            return ok ? Results.Ok(new { ok = true }) : Results.BadRequest(new { error });
        }).RequireAuthorization("RequireAdmin");

        app.MapPut("/api/admin/users/{email}/role", async (
            string email, RoleChangeRequest input, AppDbContext db, AuditLogger audit,
            Microsoft.Extensions.Caching.Memory.IMemoryCache cache,
            System.Security.Claims.ClaimsPrincipal caller, CancellationToken ct) =>
        {
            if (!AppRoles.IsValid(input.Role))
                return Results.BadRequest(new { error = "Invalid role. Must be Admin, Analyst, or Viewer." });

            email = email.Trim().ToLowerInvariant();
            var user = await db.AppUsers.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (user is null) return Results.NotFound();

            // Lockout guard: don't allow demoting the last remaining Admin.
            if (user.Role == AppRoles.Admin && input.Role != AppRoles.Admin)
            {
                var adminCount = await db.AppUsers.CountAsync(u => u.Role == AppRoles.Admin, ct);
                if (adminCount <= 1)
                    return Results.BadRequest(new { error = "Cannot demote the last Admin. Promote another user to Admin first." });
            }

            var oldRole = user.Role;
            user.Role = input.Role;
            await db.SaveChangesAsync(ct);
            cache.Remove(RoleClaimsTransformation.RoleCacheKey(email));
            await audit.WriteMspAsync("user.role_change", "user", email, $"role {oldRole} -> {input.Role}", ct);
            return Results.Ok(user);
        }).RequireAuthorization("RequireAdmin");

        app.MapDelete("/api/admin/users/{email}", async (
            string email, AppDbContext db, AuditLogger audit,
            Microsoft.Extensions.Caching.Memory.IMemoryCache cache,
            System.Security.Claims.ClaimsPrincipal caller, CancellationToken ct) =>
        {
            email = email.Trim().ToLowerInvariant();
            var user = await db.AppUsers.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (user is null) return Results.NotFound();

            // Don't allow removing yourself or the last Admin.
            if (email == AuthHelpers.GetEmail(caller))
                return Results.BadRequest(new { error = "You cannot remove your own account." });
            if (user.Role == AppRoles.Admin && await db.AppUsers.CountAsync(u => u.Role == AppRoles.Admin, ct) <= 1)
                return Results.BadRequest(new { error = "Cannot remove the last Admin." });

            var removedRole = user.Role;
            db.AppUsers.Remove(user);
            await db.SaveChangesAsync(ct);
            cache.Remove(RoleClaimsTransformation.RoleCacheKey(email));
            await audit.WriteMspAsync("user.remove", "user", email, $"removed (was {removedRole})", ct);
            return Results.NoContent();
        }).RequireAuthorization("RequireAdmin");

        // Audit trail of security-relevant actions (Admin only).
        // MSP mode: an Admin sees one log across every client, each entry labelled
        // with its client (MSP_V12_PLAN.md U9, decision Q4). Single mode: unchanged.
        app.MapGet("/api/admin/audit-log", async (AppDbContext db, Microsoft.Extensions.Options.IOptions<EditionOptions> edition, CancellationToken ct) =>
        {
            var source = edition.Value.IsMsp ? db.CrossTenant<AuditEntry>() : db.AuditEntries;
            var rows = await source.AsNoTracking().OrderByDescending(a => a.Timestamp).Take(200).ToListAsync(ct);
            var names = edition.Value.IsMsp
                ? await db.ClientTenants.AsNoTracking().ToDictionaryAsync(t => t.Id, t => t.Name, ct)
                : new Dictionary<Guid, string>();
            return Results.Ok(rows.Select(a => new
            {
                a.Id, a.Timestamp, a.ActorEmail, a.Action, a.TargetType, a.TargetId, a.Details, a.IpAddress, a.UserAgent, a.EntryHash,
                a.TenantId,
                // A purged client's entries are kept (they are the MSP's record)
                // but its name is gone; they must not read as MSP-level.
                tenantName = a.TenantId is Guid t ? (names.TryGetValue(t, out var n) ? n : (edition.Value.IsMsp ? "Removed client" : null)) : null,
            }));
        }).RequireAuthorization("RequireAdmin");

        // Full audit trail as CSV (Admin only). The export itself is audited.
        app.MapGet("/api/admin/audit-log/export", async (AppDbContext db, AuditLogger audit, HttpContext http, CancellationToken ct) =>
        {
            var (entries, total) = await AuditExport.NewestAsync(
                db.CrossTenant<AuditEntry>().AsNoTracking() /* whole chain, every tenant */, AuditExport.MaxRows, ct);
            var truncated = total > entries.Count;
            if (truncated)
            {
                // Not a line in the file: the CSV must stay loadable and verifiable
                // as it is. The page reads these and tells the admin.
                http.Response.Headers["X-Vigil-Export-Total"] = total.ToString(System.Globalization.CultureInfo.InvariantCulture);
                http.Response.Headers["X-Vigil-Export-Rows"] = entries.Count.ToString(System.Globalization.CultureInfo.InvariantCulture);
            }

            // Shared encoder: RFC-4180 quoting + formula-injection guard. Audit actor
            // names and details are tenant-controlled, so this export is a live vector.
            static string Csv(string? v) => CsvSanitizer.Field(v);

            var sb = new System.Text.StringBuilder();
            // TenantId and HashVersion last: version-1 hashes cover them, so an
            // offline check of the export needs both.
            sb.AppendLine("Id,TimestampUtc,ActorEmail,Action,TargetType,TargetId,Details,IpAddress,UserAgent,PrevHash,EntryHash,TenantId,HashVersion");
            foreach (var e in entries)
                sb.AppendLine(string.Join(',',
                    e.Id,
                    e.Timestamp.UtcDateTime.ToString("O"),
                    Csv(e.ActorEmail), Csv(e.Action), Csv(e.TargetType), Csv(e.TargetId),
                    Csv(e.Details), Csv(e.IpAddress), Csv(e.UserAgent), Csv(e.PrevHash), Csv(e.EntryHash),
                    e.TenantId?.ToString("D") ?? "", e.HashVersion));

            await audit.WriteMspAsync("audit.export", "audit_log", null,
                truncated ? $"exported the newest {entries.Count} of {total} entries as CSV" : $"exported {entries.Count} entries as CSV", ct);
            return Results.File(
                System.Text.Encoding.UTF8.GetBytes(sb.ToString()),
                "text/csv",
                $"vigil365-audit-log-{DateTimeOffset.UtcNow:yyyyMMdd-HHmmss}.csv");
        }).RequireAuthorization("RequireAdmin");

        // Verify the tamper-evident hash chain (Admin only). Recomputes every entry's
        // hash and checks the PrevHash linkage in Id order (AuditLogger.VerifyChain).
        // Entries written before the hash chain existed (EntryHash NULL) are counted
        // as "legacy" and skipped — verification starts from the first hashed entry.
        app.MapGet("/api/admin/audit-log/verify", async (AppDbContext db, CancellationToken ct) =>
        {
            var entries = await db.CrossTenant<AuditEntry>().AsNoTracking() /* whole chain, every tenant */.OrderBy(a => a.Id).ToListAsync(ct);
            var result = AuditLogger.VerifyChain(entries);

            return Results.Ok(new
            {
                valid = result.Valid,
                total = result.Total,
                verified = result.Verified,
                legacyUnhashed = result.LegacyUnhashed,
                firstBrokenId = result.FirstBrokenId,
                verifiedAt = DateTimeOffset.UtcNow
            });
        }).RequireAuthorization("RequireAdmin");
    }
}
