using Microsoft.EntityFrameworkCore;

namespace M365SecurityDashboard.Api.Data;

/// <summary>
/// Brings the database to the current schema at startup.
///
/// Installs created before migrations existed (EnsureCreated + raw DDL) are
/// BASELINED: their schema is first brought fully up to the InitialCreate model
/// by the idempotent legacy DDL, then InitialCreate is recorded as applied
/// without running. Newer migrations then apply normally.
/// </summary>
public static class DatabaseStartup
{
    public static void MigrateWithLegacyBaseline(AppDbContext db, ILogger logger)
    {
        // The legacy-baseline rescue is SQL Server only, by construction: it
        // exists for installs that predate migrations, and every one of those is
        // a SQL Server database. A Postgres database is always a fresh install
        // whose schema comes from migrations alone, so the T-SQL below must
        // never run there.
        if (db.Database.IsSqlServer() && db.Database.CanConnect() && !db.Database.GetAppliedMigrations().Any())
        {
            var isLegacyDb = db.Database
                .SqlQueryRaw<int>("SELECT CASE WHEN OBJECT_ID(N'[SecurityAlerts]', N'U') IS NOT NULL THEN 1 ELSE 0 END AS [Value]")
                .AsEnumerable().First() == 1;
            if (isLegacyDb)
            {
                // Older installs may be missing later idempotent patches —
                // apply them all so the DB matches the model we baseline to.
                db.Database.ExecuteSqlRaw(AlertingSchema.EnsureTablesSql);
                var baseline = db.Database.GetMigrations().First();
                db.Database.ExecuteSqlRaw("""
                    IF OBJECT_ID(N'[__EFMigrationsHistory]', N'U') IS NULL
                    CREATE TABLE [__EFMigrationsHistory] (
                        [MigrationId] nvarchar(150) NOT NULL CONSTRAINT [PK___EFMigrationsHistory] PRIMARY KEY,
                        [ProductVersion] nvarchar(32) NOT NULL);
                    """);
                // ProductVersion is informational; it records the EF version
                // InitialCreate was generated with, not the running one.
                db.Database.ExecuteSql($"""
                    IF NOT EXISTS (SELECT 1 FROM [__EFMigrationsHistory] WHERE [MigrationId] = {baseline})
                    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion]) VALUES ({baseline}, '8.0.11');
                    """);
                logger.LogInformation("Baselined pre-migration database at {Migration}.", baseline);
            }
        }
        db.Database.Migrate();
    }
}
