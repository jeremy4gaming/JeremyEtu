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
        await using var db = new GameDbContext(new DbContextOptionsBuilder<GameDbContext>().UseSqlite("Data Source=:memory:").Options);
        await db.Database.OpenConnectionAsync(ct);
        await db.GetService<IMigrator>().MigrateAsync("ScoreRankingIndex", ct);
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
}
