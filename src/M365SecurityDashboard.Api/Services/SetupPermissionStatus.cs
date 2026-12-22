using System.Collections.Concurrent;
using System.Text.Json;

namespace M365SecurityDashboard.Api.Services;

/// <summary>
/// What the dashboard's own Graph calls showed about each permission, per tenant. Several permissions
/// are never used by the collector, so its last run cannot say whether they were granted. Kept in memory:
/// the dashboard reads every section when it loads, so this refills itself after a restart.
/// </summary>
public sealed class GraphPermissionObservations
{
    private readonly ConcurrentDictionary<(Guid Tenant, string Permission), bool> _seen = new();

    public void Record(Guid? tenant, string permission, bool granted) => _seen[(tenant ?? Guid.Empty, permission)] = granted;

    public IReadOnlyDictionary<string, bool> For(Guid? tenant) =>
        _seen.Where(kv => kv.Key.Tenant == (tenant ?? Guid.Empty)).ToDictionary(kv => kv.Key.Permission, kv => kv.Value);
}

/// <summary>
/// Which Graph permissions are working, missing or not checked. Pure evaluation of the last run's failed
/// sources, the Purview audit feeds and the dashboard's own calls, so Setup can't say "all working"
/// about a permission nothing has looked at.
/// </summary>
public static class SetupPermissionStatus
{
    public const string Granted = "granted";
    public const string Missing = "missing";
    public const string Unknown = "unknown";

    private const string AuditSearch = "AuditLogsQuery.Read.All";

    /// <param name="Optional">Vigil365 works without it; only the listed features stay empty.</param>
    public sealed record Item(string Permission, IReadOnlyList<string> Features, string Status, bool Optional);

    public static IReadOnlyList<Item> Evaluate(
        bool hasRun, IReadOnlySet<string> failedSources, IReadOnlyCollection<string> auditFeedStatuses,
        IReadOnlyDictionary<string, bool> observed)
    {
        string Observed(string permission) => observed.TryGetValue(permission, out var ok) ? (ok ? Granted : Missing) : Unknown;

        // A source that failed is almost certainly missing its permission; one that ran is fine.
        var collected = GraphErrorHint.AllRequirements()
            .GroupBy(r => r.Permission)
            .Select(g => new Item(g.Key, g.Select(r => r.Source).Order().ToArray(),
                hasRun && g.Any(r => failedSources.Contains(r.Source)) || Observed(g.Key) == Missing ? Missing
                    : hasRun ? Granted : Unknown,
                Optional: false))
            .ToList();

        // "AuditLog.Read.All and Reports.Read.All" is one row that covers both names.
        var covered = collected.SelectMany(i => i.Permission.Split(" and ")).ToHashSet(StringComparer.OrdinalIgnoreCase);

        string StatusOf(string permission) => permission != AuditSearch ? Observed(permission)
            : auditFeedStatuses.Contains(PurviewAuditCollector.StatusNeedsPermission) ? Missing
            // Microsoft accepts a search only from an app that holds the permission.
            : auditFeedStatuses.Any(s => s is PurviewAuditCollector.StatusOk or PurviewAuditCollector.StatusWaiting) ? Granted
            : Unknown;

        IEnumerable<Item> Rest(IEnumerable<GraphPermissionList.Permission> list, bool optional) => list
            .Where(p => !covered.Contains(p.Name))
            .Select(p => new Item(p.Name, [p.Feature], StatusOf(p.Name), optional));

        return collected
            .Concat(Rest(GraphPermissionList.Required, false))
            .Concat(Rest(GraphPermissionList.Optional, true))
            .OrderBy(i => i.Permission, StringComparer.Ordinal)
            .ToList();
    }

    /// <summary>The sources that failed on a run, from its stored JSON. Malformed detail counts as none.</summary>
    public static IReadOnlySet<string> FailedSources(string? details)
    {
        var failed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (details is null) return failed;
        try
        {
            foreach (var f in JsonSerializer.Deserialize<List<Dictionary<string, string>>>(details) ?? [])
                if (f.TryGetValue("source", out var s)) failed.Add(s);
        }
        catch (JsonException) { /* no known failures */ }
        return failed;
    }
}
