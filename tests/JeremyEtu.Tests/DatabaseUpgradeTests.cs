using JeremyEtu.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace JeremyEtu.Tests;

/// <summary>The site updates its own database when it starts: what an older version wrote must survive.</summary>
public sealed class DatabaseUpgradeTests
{
    [Fact]
    public async Task ADatabaseWithPlayerAccountsLosesThemAndKeepsItsScores()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var db = await OpenAtAsync("ScoreRankingIndex", ct);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO AspNetUsers (Id, UserName, PasswordHash, EmailConfirmed, PhoneNumberConfirmed, TwoFactorEnabled, LockoutEnabled, AccessFailedCount)
            VALUES ('user', 'Ada', 'hash', 0, 0, 0, 0, 0);
            INSERT INTO Profiles (Id, DisplayName, TotalStars, RankedScores, JoinedAtUtc, UserId)
            VALUES ('profile', 'Ada', 0, 0, '2026-10-30 10:00:00+00:00', 'user');
            INSERT INTO Scores (Id, PlayerId, PlayerName, LevelId, LevelName, Attempts, Accuracy, Percentage, Stars, CompletedAtUtc, IsVerified)
            VALUES ('score', 'profile', 'Ada', 'nebula-run', 'Nebula Run', 2, 95, 100, 1, '2026-10-30 10:05:00+00:00', 0);
            """, ct);

        await db.Database.MigrateAsync(ct);

        var score = await db.Scores.SingleAsync(ct);
        Assert.Equal(("Ada", "nebula-run", 2, 100), (score.PlayerName, score.LevelId, score.Attempts, score.Percentage));
        Assert.Equal(new DateTimeOffset(2026, 10, 30, 10, 5, 0, TimeSpan.Zero), score.CompletedAtUtc);
        var tables = await db.Database.SqlQuery<string>($"SELECT name AS Value FROM sqlite_master WHERE type = 'table'").ToListAsync(ct);
        Assert.DoesNotContain(tables, name => name.StartsWith("AspNet", StringComparison.Ordinal) || name is "Profiles");
    }

    [Fact]
    public async Task ADatabaseWithTheFirstCoursesKeepsItsScoresAndAsksForTheFilesAgain()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var db = await OpenAtAsync("RemovePlayerAccounts", ct);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO Levels (Id, Name, Author, Version, Difficulty, Length, Theme, IsPublished, UpdatedAtUtc)
            VALUES ('nebula-run', 'Nebula Run', 'J', '1', 1, 300, 'Neon', 1, '2026-10-30 10:00:00+00:00');
            INSERT INTO LevelObjects (LevelId, Position, ObjectId, Type, X, Y, Width, Height, Rotation, Solid, ZIndex)
            VALUES ('nebula-run', 0, 'ground', 'Block', 0, -1, 26, 2, 0, 1, 0);
            INSERT INTO Scores (Id, PlayerName, LevelId, Attempts, Percentage, CompletedAtUtc)
            VALUES ('score', 'Ada', 'nebula-run', 2, 100, '2026-10-30 10:05:00+00:00');
            PRAGMA user_version = 1234;
            """, ct);

        await db.Database.MigrateAsync(ct);

        Assert.Equal("nebula-run", (await db.Scores.SingleAsync(ct)).LevelId);
        Assert.Empty(await db.Levels.Include(level => level.Objects).ToListAsync(ct));
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT user_version AS Value FROM pragma_user_version").SingleAsync(ct));
    }

    /// <summary>A database in memory, as the migration of an older version left it.</summary>
    private static async Task<GameDbContext> OpenAtAsync(string migration, CancellationToken ct)
    {
        var db = new GameDbContext(new DbContextOptionsBuilder<GameDbContext>().UseSqlite("Data Source=:memory:").Options);
        await db.Database.OpenConnectionAsync(ct).ConfigureAwait(true);
        await db.GetService<IMigrator>().MigrateAsync(migration, ct).ConfigureAwait(true);
        return db;
    }
}
