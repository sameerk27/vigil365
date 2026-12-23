using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using Microsoft.EntityFrameworkCore;
using M365SecurityDashboard.Api.Services.Common;

namespace M365SecurityDashboard.Api.Services;

/// <summary>
/// Hourly maintenance for outbound notifications:
///  1. Digest mode — once per day at DigestHourUtc, batches the alerts triggered
///     since the last digest into a single rollup per digest-enabled channel.
///  2. Delivery-failure alerting — when a channel accumulates enough consecutive
///     failed attempts, logs a warning and (debounced) notifies via any healthy
///     channel so a silently-broken webhook doesn't go unnoticed.
/// </summary>
public sealed class NotificationDigestWorker(
    IServiceProvider services,
    ILogger<NotificationDigestWorker> logger) : BackgroundService
{
    private static readonly TimeSpan StartupDelay = TimeSpan.FromMinutes(4);
    private static readonly TimeSpan Interval = TimeSpan.FromHours(1);
    private static readonly TimeSpan FailureAlertDebounce = TimeSpan.FromHours(6);
    private static readonly TimeSpan MaxBacklog = TimeSpan.FromDays(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try { await Task.Delay(StartupDelay, stoppingToken); }
        catch (OperationCanceledException) { return; }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await Data.Tenancy.TenantIterator.ForEachActiveTenantAsync(services, logger, "Notification digest", async (sp, tenant, ct) =>
                {
                    var db = sp.GetRequiredService<AppDbContext>();
                    var sender = sp.GetRequiredService<NotificationSender>();
                    await TickAsync(db, sender, DateTimeOffset.UtcNow, ct);
                }, stoppingToken);

                // Then the MSP-level pass, deliberately with no tenant in scope.
                using (var scope = services.CreateScope())
                {
                    var sp = scope.ServiceProvider;
                    await MspTickAsync(sp.GetRequiredService<AppDbContext>(), sp.GetRequiredService<NotificationSender>(),
                        sp.GetRequiredService<TenantRollupService>(), sp.GetRequiredService<IConfiguration>(), DateTimeOffset.UtcNow, stoppingToken);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                logger.LogError(ex, "Notification digest tick failed");
            }

            try { await Task.Delay(Interval, stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }

    /// <summary>One maintenance pass. Public + parameterized on `now` for testability.</summary>
    public async Task TickAsync(AppDbContext db, NotificationSender sender, DateTimeOffset now, CancellationToken ct)
    {
        var install = await db.InstallSettingsAsync(ct);
        if (install is null) return;

        // Digest/failure timestamps advance per tenant, on the routing row; the
        // effective settings carry them in for the checks below.
        var routing = await db.TenantNotificationRoutings.FirstOrDefaultAsync(ct);
        if (routing is null) { routing = new TenantNotificationRouting(); db.TenantNotificationRoutings.Add(routing); }
        var cfg = NotificationRouting.Apply(install, routing);

        await MaybeSendDigestAsync(db, sender, cfg, now, ct);
        await MaybeAlertOnFailuresAsync(db, sender, cfg, now, ct);
        routing.LastDigestAt = cfg.LastDigestAt;
        routing.LastFailureAlertAt = cfg.LastFailureAlertAt;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// The MSP digest: one email a day summarising every active client, worst
    /// first. Runs outside any tenant (cross-tenant by design) and only when the
    /// install has more than one active tenant — a single-tenant install has the
    /// per-tenant digest for that.
    /// </summary>
    public async Task MspTickAsync(AppDbContext db, NotificationSender sender, TenantRollupService rollup, IConfiguration config, DateTimeOffset now, CancellationToken ct)
    {
        var install = await db.InstallSettingsAsync(ct);
        if (install is null || !TenantRollupService.IsMspDigestDue(install, now)) return;

        var tenants = await db.ClientTenants.AsNoTracking().Where(t => t.IsActive).OrderBy(t => t.Name).ToListAsync(ct);
        var previous = install.LastMspDigestAt;
        install.LastMspDigestAt = now;
        await db.SaveChangesAsync(ct);
        if (tenants.Count < 2) { logger.LogDebug("MSP digest due but only {Count} active tenant(s); skipping.", tenants.Count); return; }
        if (string.IsNullOrWhiteSpace(install.DefaultRecipient)) { logger.LogWarning("MSP digest enabled but no default recipient is set."); return; }

        var rows = await rollup.BuildAsync(tenants, ct);
        var html = TenantRollupService.MspDigestHtml(rows, now, config["Auth:RedirectUri"]);
        var (ok, error) = await sender.SendReportEmailAsync(install, install.DefaultRecipient.Split(','), TenantRollupService.MspDigestSubject(rows), html, [], ct);
        if (ok) logger.LogInformation("MSP digest sent for {Count} clients.", rows.Count);
        else
        {
            // Not sent, so still due: the next hourly tick tries again.
            install.LastMspDigestAt = previous;
            await db.SaveChangesAsync(ct);
            logger.LogWarning("MSP digest failed: {Error}", error);
        }
    }

    private async Task MaybeSendDigestAsync(AppDbContext db, NotificationSender sender, NotificationSettings cfg, DateTimeOffset now, CancellationToken ct)
    {
        if (!ShouldSendDigest(cfg, now)) return;

        var since = cfg.LastDigestAt ?? now.AddDays(string.Equals(cfg.DigestFrequency, "weekly", StringComparison.OrdinalIgnoreCase) ? -7 : -1);
        // A channel that stays broken keeps its start point; this bounds what it can pile up.
        if (since < now - MaxBacklog) since = now - MaxBacklog;
        var candidates = await db.TriggeredAlerts.AsNoTracking()
            .Where(a => a.TriggeredAt > since)
            .ToListAsync(ct);
        var pending = PendingForDigest(candidates, cfg.MinSeverity);

        if (pending.Count == 0)
        {
            cfg.LastDigestAt = now;
            logger.LogDebug("Digest hour reached but no pending alerts to roll up.");
            return;
        }
        var (sent, attempted) = await sender.SendDigestRollupAsync(db, cfg, pending, ct);
        if (attempted > 0 && sent == 0)
        {
            // Nobody got it: keep the start point, so the retry (next hour) still covers these alerts.
            // One channel getting through counts as sent, or that channel would get it twice.
            cfg.LastDigestAt = since;
            logger.LogWarning("The {Frequency} digest of {Count} alerts could not be delivered; it will be tried again.", cfg.DigestFrequency, pending.Count);
            return;
        }
        cfg.LastDigestAt = now;
        logger.LogInformation("Sent {Frequency} digest of {Count} alerts to {Channels} channel(s).", cfg.DigestFrequency, pending.Count, sent);
    }

    private async Task MaybeAlertOnFailuresAsync(AppDbContext db, NotificationSender sender, NotificationSettings cfg, DateTimeOffset now, CancellationToken ct)
    {
        // Inspect a bounded recent window so a long-ago failure streak can't linger.
        var recent = await db.NotificationLogs.AsNoTracking()
            .OrderByDescending(l => l.SentAt).Take(200).ToListAsync(ct);
        var failing = NotificationHealth.FailingChannels(recent, cfg.FailureAlertThreshold);
        if (failing.Count == 0) return;

        if (cfg.LastFailureAlertAt is { } lastAlert && now - lastAlert < FailureAlertDebounce) return;

        var summary = string.Join("; ", failing.Select(f => $"{f.Channel} ({f.ConsecutiveFailures} consecutive failures)"));
        logger.LogWarning("Notification delivery failing: {Summary}", summary);
        cfg.LastFailureAlertAt = now;

        // Best-effort heads-up through a channel that is still healthy. If email is the
        // broken one, this simply no-ops on that channel.
        var notice = new TriggeredAlert
        {
            Id = Guid.NewGuid(),
            PolicyName = "Notification delivery failure",
            Severity = "high",
            Category = "system",
            Condition = $"Delivery failing on: {summary}",
            MetricValue = failing.Sum(f => f.ConsecutiveFailures),
            Threshold = Math.Max(1, cfg.FailureAlertThreshold),
            TriggeredAt = now,
            Status = "new",
        };
        var failingChannels = failing.Select(f => f.Channel).ToHashSet(StringComparer.OrdinalIgnoreCase);
        await sender.DispatchDeliveryFailureAsync(db, cfg, notice, failingChannels, ct);
    }

    /// <summary>
    /// Whether a digest is due at <paramref name="now"/>: at least one channel is in
    /// digest mode, the hour has come, and no digest has yet been sent today.
    /// </summary>
    public static bool ShouldSendDigest(NotificationSettings cfg, DateTimeOffset now)
    {
        if (!(cfg.TeamsDigest || cfg.EmailDigest || cfg.WebhookDigest)) return false;
        if (!HourReached(cfg.DigestHourUtc, cfg.LastDigestAt, now)) return false;
        if (string.Equals(cfg.DigestFrequency, "weekly", StringComparison.OrdinalIgnoreCase) && now.DayOfWeek != DayOfWeek.Monday) return false;
        // Only one digest per calendar day, even though the worker ticks hourly.
        if (cfg.LastDigestAt is { } last && last.UtcDateTime.Date == now.UtcDateTime.Date) return false;
        return true;
    }

    /// <summary>
    /// The configured hour, or a later one the same day, so a failed or missed digest is retried.
    /// The very first one waits for its hour: switching digests on at noon should not send one at once.
    /// </summary>
    public static bool HourReached(int hourUtc, DateTimeOffset? last, DateTimeOffset now)
    {
        var hour = Math.Clamp(hourUtc, 0, 23);
        return now.Hour == hour || (last is not null && now.Hour > hour);
    }

    /// <summary>Filters candidate alerts to those at or above the configured minimum severity, most-severe first.</summary>
    public static List<TriggeredAlert> PendingForDigest(IEnumerable<TriggeredAlert> candidates, string minSeverity)
    {
        var minRank = Rank(minSeverity);
        return candidates
            .Where(a => Rank(a.Severity) >= minRank)
            .OrderByDescending(a => Rank(a.Severity)).ThenByDescending(a => a.TriggeredAt)
            .ToList();
    }

    // An unrecognised severity ranks as low, matching NotificationSender's filter.
    private static int Rank(string? sev) => SeverityScale.Rank(sev, unknownAs: SeverityScale.Low);
}
