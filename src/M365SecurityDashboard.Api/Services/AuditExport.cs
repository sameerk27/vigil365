using M365SecurityDashboard.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace M365SecurityDashboard.Api.Services;

/// <summary>Which audit entries the CSV export holds.</summary>
public static class AuditExport
{
    /// <summary>The most rows one export holds; the whole file is built in memory.</summary>
    public const int MaxRows = 100_000;

    /// <summary>
    /// The newest entries up to the cap, oldest first, and how many exist in all.
    /// An export is usually wanted for recent activity, so when the log is longer
    /// than the cap it is the oldest entries that are left out, never the newest.
    /// The rows stay in chain order: a contiguous run of the hash chain still
    /// verifies offline from its first entry's PrevHash.
    /// </summary>
    public static async Task<(List<AuditEntry> Entries, int Total)> NewestAsync(
        IQueryable<AuditEntry> all, int cap, CancellationToken ct)
    {
        var total = await all.CountAsync(ct);
        var newest = await all.OrderByDescending(a => a.Id).Take(cap).ToListAsync(ct);
        newest.Reverse();
        return (newest, total);
    }
}
