using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using JeremyEtu.Features;
using JeremyEtu.Features.Immersive;
using JeremyEtu.Features.Presence;
using JeremyEtu.Infrastructure.Http;
using JeremyEtu.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace JeremyEtu.Tests;

public sealed class ServerFeatureTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);

    /// <summary>Flat ground with a spike every ten units: a run crosses as many of them as it has <see cref="Presses"/>.</summary>
    private async Task AddLevelAsync(string id, string name, int difficulty, int spikes = 0)
    {
        using var scope = fixture.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GameDbContext>();
        var level = new Level
        {
            Id = id,
            Name = name,
            Difficulty = difficulty,
            Length = 100,
            Theme = "Coast"
        };
        level.Objects.Add(new LevelObject { LevelId = id, Position = 0, Type = GameObjectType.Ground, X = -10, Width = 200, Height = 2, Y = -2 });
        for (var rank = 1; rank <= spikes; rank++)
        {
            level.Objects.Add(new LevelObject { LevelId = id, Position = rank, Type = GameObjectType.Spike, X = 10 * rank, Y = 0, Width = 1, Height = 1 });
        }

        db.Levels.Add(level);
        await db.SaveChangesAsync(TestContext.Current.CancellationToken).ConfigureAwait(true);
    }

    /// <summary>
    /// Presses to jump over the first spikes. A jump is four units long, a step a fifteenth of a unit: each spike is under the
    /// middle of its jump. The run ends on the next one: at 10, 20, 30 %…
    /// </summary>
    private static int[] Presses(int spikes) =>
        [.. Enumerable.Range(1, spikes).Select(rank => ((20 * rank) - 3) * 15 / 2).SelectMany(down => new[] { down, down + 5 })];

    [Fact]
    public async Task LevelCatalogListsLevelsByDifficultyThenNameAndServesThemById()
    {
        await AddLevelAsync("zeta", "Zeta", 1);
        await AddLevelAsync("alpha", "Alpha", 1);
        await AddLevelAsync("hard", "Hard", 99);

        var summaries = await fixture.Client.GetFromJsonAsync<LevelSummaryDto[]>("/api/immersive/levels", TestContext.Current.CancellationToken);
        Assert.NotNull(summaries);
        Assert.Equal(["alpha", "zeta", "hard"], summaries.Select(level => level.Id).Where(id => id is "alpha" or "zeta" or "hard"));

        var level = await fixture.Client.GetFromJsonAsync<JsonElement>("/api/immersive/levels/alpha", TestContext.Current.CancellationToken);
        Assert.Equal("Alpha", level.GetProperty("name").GetString());
        Assert.Equal(1, level.GetProperty("objects").GetArrayLength());
        Assert.Equal("Ground", level.GetProperty("objects")[0].GetProperty("type").GetString());

        using var missing = await fixture.Client.GetAsync(new Uri("/api/immersive/levels/does-not-exist", UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task ShippedLevelFilesAreImportedIntoTheDatabaseAndAgainOnlyWhenTheyChange()
    {
        await using var scope = fixture.Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<GameDbContext>();
        Assert.True(await db.Levels.CountAsync(TestContext.Current.CancellationToken) >= 18);
        Assert.True(await db.JourneyLevels.AnyAsync(level => level.Id == "aube-des-dunes", TestContext.Current.CancellationToken));
        Assert.False(await db.JourneyLevels.AnyAsync(level => level.Id == "broken-level", TestContext.Current.CancellationToken));
        Assert.False(await db.Levels.AnyAsync(level => level.Id.StartsWith("broken-"), TestContext.Current.CancellationToken));

        var seeder = scope.ServiceProvider.GetRequiredService<GameContentSeeder>();
        await AddLevelAsync("added-by-hand", "Added", 1);
        await seeder.SeedAsync(db, TestContext.Current.CancellationToken);
        Assert.True(await db.Levels.AnyAsync(level => level.Id == "added-by-hand", TestContext.Current.CancellationToken));

        var file = Path.Combine(fixture.StorageRoot, "levels", "immersive", "nebula-run.json");
        var course = await File.ReadAllTextAsync(file, TestContext.Current.CancellationToken);
        await File.WriteAllTextAsync(file, course.Replace("\"Nebula Run\"", "\"Nebula Run II\"", StringComparison.Ordinal), TestContext.Current.CancellationToken);
        var objects = await db.LevelObjects.CountAsync(item => item.LevelId == "nebula-run", TestContext.Current.CancellationToken);
        await seeder.SeedAsync(db, TestContext.Current.CancellationToken);

        Assert.Equal("Nebula Run II", await db.Levels.Where(level => level.Id == "nebula-run").Select(level => level.Name).SingleAsync(TestContext.Current.CancellationToken));
        Assert.Equal(objects, await db.LevelObjects.CountAsync(item => item.LevelId == "nebula-run", TestContext.Current.CancellationToken));
        Assert.False(await db.Levels.AnyAsync(level => level.Id == "added-by-hand", TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task ScoresAreRankedAndPagedByTheDatabase()
    {
        var ct = TestContext.Current.CancellationToken;
        await AddLevelAsync("paging-level", "Paging", 3, spikes: 9);
        for (var index = 0; index < 5; index++)
        {
            using var response = await fixture.Client.PostAsJsonAsync("/api/immersive/scores",
                new SubmitScoreRequestDto($"Pager {index}", "paging-level", index + 1, Presses(index)), ct);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        var page = await fixture.Client.GetFromJsonAsync<ScoreDto[]>("/api/immersive/scores/level/paging-level?take=2&skip=1", ct);
        Assert.Equal([40, 30], page!.Select(score => score.Percentage));
        var all = await fixture.Client.GetFromJsonAsync<ScoreDto[]>("/api/immersive/scores/level/paging-level?take=100000&skip=-3", ct);
        Assert.Equal(5, all!.Length);
    }

    [Fact]
    public async Task ACourseRanksTheBestRunOfEachPlayer()
    {
        var ct = TestContext.Current.CancellationToken;
        const string levelId = "ranking-level";
        await AddLevelAsync(levelId, "Ranking", 2, spikes: 9);
        foreach (var (name, attempts, spikes) in new[] { ("Ranker", 5, 4), ("Ranker", 2, 8), ("Ranker", 2, 8), ("Autre", 1, 8), ("Dernier", 5, 4) })
        {
            using var response = await fixture.Client.PostAsJsonAsync("/api/immersive/scores",
                new SubmitScoreRequestDto(name, levelId, attempts, Presses(spikes)), ct);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        var ranking = await fixture.Client.GetFromJsonAsync<ScoreDto[]>($"/api/immersive/scores/level/{levelId}", ct);
        Assert.Equal([new("Autre", 1, 90), new("Ranker", 2, 90), new("Dernier", 5, 50)], ranking!);
        var nobody = await fixture.Client.GetFromJsonAsync<ScoreDto[]>("/api/immersive/scores/level/empty-level", ct);
        Assert.Empty(nobody!);
    }

    [Fact]
    public async Task ACourseThatHasChangedStartsItsRankingAgain()
    {
        var ct = TestContext.Current.CancellationToken;
        const string levelId = "changed-level";
        await AddLevelAsync(levelId, "Changed", 2);
        await using var scope = fixture.Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<GameDbContext>();
        db.Scores.Add(new Score { Id = "before-the-change", PlayerName = "Avant", LevelId = levelId, CourseVersion = 1, Attempts = 1, Percentage = 100 });
        await db.SaveChangesAsync(ct);

        using var response = await fixture.Client.PostAsJsonAsync("/api/immersive/scores", new SubmitScoreRequestDto("Après", levelId, 3, []), ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var ranking = await fixture.Client.GetFromJsonAsync<ScoreDto[]>($"/api/immersive/scores/level/{levelId}", ct);
        Assert.Equal([new("Après", 3, 100)], ranking!);
        Assert.Equal(2, await db.Scores.CountAsync(score => score.LevelId == levelId, ct));
    }

    [Fact]
    public async Task JourneyLevelsExposeSummariesAndRejectUnknownIds()
    {
        var ct = TestContext.Current.CancellationToken;
        var levels = await fixture.Client.GetFromJsonAsync<JsonElement[]>("/api/journey/levels", ct);
        Assert.All(levels!, level => Assert.True(level.TryGetProperty("name", out _) && level.TryGetProperty("difficulty", out _)));
        var difficulties = levels!.Select(level => level.GetProperty("difficulty").GetInt32()).ToArray();
        Assert.Equal(difficulties.Order(), difficulties);
        using var missing = await fixture.Client.GetAsync(new Uri("/api/journey/levels/never-existed", UriKind.Relative), ct);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        using var broken = await fixture.Client.GetAsync(new Uri("/api/journey/levels/broken-level", UriKind.Relative), ct);
        Assert.Equal(HttpStatusCode.NotFound, broken.StatusCode);
    }

    [Fact]
    public async Task ApiExceptionHandlerWritesProblemDetailsOnlyForApiRoutes()
    {
        var services = new ServiceCollection().AddLogging().AddProblemDetails().BuildServiceProvider();
        var handler = new ApiExceptionHandler(services.GetRequiredService<Microsoft.AspNetCore.Http.IProblemDetailsService>(), NullLogger<ApiExceptionHandler>.Instance);

        var api = new DefaultHttpContext { RequestServices = services };
        api.Request.Path = "/api/immersive/scores";
        api.Response.Body = new MemoryStream();
        Assert.True(await handler.TryHandleAsync(api, new InvalidOperationException("boom"), TestContext.Current.CancellationToken));
        Assert.Equal(StatusCodes.Status500InternalServerError, api.Response.StatusCode);
        api.Response.Body.Position = 0;
        var problem = await JsonSerializer.DeserializeAsync<ProblemDetails>(api.Response.Body, WebJson, TestContext.Current.CancellationToken);
        Assert.Equal("An unexpected error occurred.", problem!.Title);
        Assert.DoesNotContain("boom", problem.Detail ?? "", StringComparison.Ordinal);

        var page = new DefaultHttpContext { RequestServices = services };
        page.Request.Path = "/projets";
        Assert.False(await handler.TryHandleAsync(page, new InvalidOperationException(), TestContext.Current.CancellationToken));
    }

    [Fact]
    public void PresenceRulesNormalizeUntrustedInput()
    {
        Assert.Equal("unknown", PresenceRules.NormalizeLevelId("  "));
        Assert.Equal("lvl", PresenceRules.NormalizeLevelId(" lvl "));
        Assert.Equal("Invité", PlayerName.Normalize(""));
        Assert.Equal(32, PlayerName.Normalize(new string('x', 80)).Length);
        Assert.Equal("#22d3ee", PresenceRules.NormalizeColor(new string('#', 17)));
        Assert.Equal("#22d3ee", PresenceRules.NormalizeColor(" "));
        Assert.Equal("#ff0000", PresenceRules.NormalizeColor(" #ff0000 "));
        Assert.False(PresenceRules.AffectsCount(null));

        var presence = PresenceRules.NewPresence("c1", "lvl", " Ysé ", "bad-color-bad-color-bad");
        Assert.Equal("Ysé", presence.PlayerName);
        Assert.Equal("#22d3ee", presence.Color);
        Assert.True(PresenceRules.AffectsCount(presence));
        Assert.False(PresenceRules.AffectsCount(presence with { IsLevelComplete = true }));
    }

    [Fact]
    public void RegistryKeepsTheLatestStateOfEachConnection()
    {
        var registry = new PlayerPresenceRegistry();
        var first = PresenceRules.NewPresence("a", "lvl", "A", "#fff");
        registry.Join(first);
        registry.Update(first with { X = 5 });

        Assert.Equal(5, registry.Find("a")!.X);
        Assert.Null(registry.Find("zzz"));
        Assert.Null(registry.Remove("zzz"));
    }
}
