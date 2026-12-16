using M365SecurityDashboard.Api.Data;
using M365SecurityDashboard.Api.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Logging.Abstractions;

namespace M365SecurityDashboard.Api.Tests.Relational;

/// <summary>
/// The startup path every install runs, on a real database. The legacy baseline
/// is the one an upgrade from a pre-migration install depends on, and nothing
/// else exercises it: a change of EF Core major version is exactly when it breaks.
/// </summary>
[Collection(RelationalEnginesCollection.Name)]
public sealed class DatabaseStartupTests(RelationalEngines engines)
{
    [SkippableTheory, MemberData(nameof(RelationalEngines.All), MemberType = typeof(RelationalEngines))]
    public async Task A_fresh_database_gets_every_migration(DatabaseProvider provider)
    {
        await using var db = engines.CreateEmptyDatabase(provider);

        DatabaseStartup.MigrateWithLegacyBaseline(db, NullLogger.Instance);

        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
        Assert.Equal(db.Database.GetMigrations().Count(), (await db.Database.GetAppliedMigrationsAsync()).Count());
    }

    [SkippableFact]
    public async Task A_pre_migration_SQL_Server_install_is_baselined_then_brought_up_to_date()
    {
        await using var db = engines.CreateEmptyDatabase(DatabaseProvider.SqlServer);
        // A pre-migration install: the InitialCreate schema, with no migration history.
        var initialCreate = db.Database.GetMigrations().First();
        await db.GetService<IMigrator>().MigrateAsync(initialCreate);
        await db.Database.ExecuteSqlRawAsync("DROP TABLE [__EFMigrationsHistory]");
        Assert.Empty(await db.Database.GetAppliedMigrationsAsync());

        DatabaseStartup.MigrateWithLegacyBaseline(db, NullLogger.Instance);

        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
        Assert.Contains(initialCreate, await db.Database.GetAppliedMigrationsAsync());
        // Every table the model expects is there with the columns EF selects.
        foreach (var entityType in db.Model.GetEntityTypes())
        {
            var set = (IQueryable)typeof(DbContext).GetMethod(nameof(DbContext.Set), Type.EmptyTypes)!
                .MakeGenericMethod(entityType.ClrType).Invoke(db, null)!;
            await set.Cast<object>().AsNoTracking().Take(1).ToListAsync();
        }
    }

    [SkippableFact]
    public async Task Starting_twice_changes_nothing()
    {
        await using var db = engines.CreateEmptyDatabase(DatabaseProvider.SqlServer);
        DatabaseStartup.MigrateWithLegacyBaseline(db, NullLogger.Instance);
        var applied = (await db.Database.GetAppliedMigrationsAsync()).ToList();

        DatabaseStartup.MigrateWithLegacyBaseline(db, NullLogger.Instance);

        Assert.Equal(applied, await db.Database.GetAppliedMigrationsAsync());
    }

    [SkippableTheory, MemberData(nameof(RelationalEngines.All), MemberType = typeof(RelationalEngines))]
    public async Task A_trend_percentage_that_was_not_read_is_stored_as_empty(DatabaseProvider provider)
    {
        await using var db = await engines.CreateMigratedDatabaseAsync(provider);
        db.TrendSnapshots.Add(new TrendSnapshot { SecureScorePct = null, MfaCoveragePct = 87.5 });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var stored = await db.TrendSnapshots.SingleAsync();
        Assert.Null(stored.SecureScorePct);
        Assert.Equal(87.5, stored.MfaCoveragePct);
    }
}
