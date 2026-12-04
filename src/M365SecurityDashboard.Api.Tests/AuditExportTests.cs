using M365SecurityDashboard.Api.Models;
using M365SecurityDashboard.Api.Services;

namespace M365SecurityDashboard.Api.Tests;

public sealed class AuditExportTests
{
    private static void Seed(Data.AppDbContext db, int count)
    {
        for (var i = 1; i <= count; i++)
            db.AuditEntries.Add(new AuditEntry { Id = i, Action = $"action-{i}", Timestamp = DateTimeOffset.UtcNow.AddMinutes(i) });
        db.SaveChanges();
    }

    [Fact]
    public async Task A_log_longer_than_the_cap_keeps_the_newest_entries_in_chain_order()
    {
        using var db = TestAppDbContextFactory.Create();
        Seed(db, 12);

        var (entries, total) = await AuditExport.NewestAsync(db.CrossTenant<AuditEntry>(), cap: 5, CancellationToken.None);

        Assert.Equal(12, total);
        Assert.Equal(new long[] { 8, 9, 10, 11, 12 }, entries.Select(e => e.Id));
    }

    [Fact]
    public async Task A_log_within_the_cap_is_exported_whole()
    {
        using var db = TestAppDbContextFactory.Create();
        Seed(db, 3);

        var (entries, total) = await AuditExport.NewestAsync(db.CrossTenant<AuditEntry>(), cap: 5, CancellationToken.None);

        Assert.Equal(3, total);
        Assert.Equal(new long[] { 1, 2, 3 }, entries.Select(e => e.Id));
    }
}
