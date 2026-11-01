using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Levels;
using MudBlazorWebAppJeremyEtu.Features.Presence;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class ServerFeatureTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);

    private async Task AddLevelAsync(string id, string name, int difficulty)
    {
        using var scope = fixture.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GameDbContext>();
        var level = new Level
        {
            Id = id,
            Name = name,
            Author = "Test",
            Version = "1.0.0",
            Difficulty = difficulty,
            Length = 12.5,
            Theme = "Coast",
            IsPublished = true,
            UpdatedAtUtc = DateTimeOffset.UnixEpoch
        };
        level.Objects.Add(new LevelObject { LevelId = id, Position = 0, ObjectId = "g1", Type = GameObjectType.Block, Width = 4, Height = 2, Y = -1, Solid = true });
        db.Levels.Add(level);
        await db.SaveChangesAsync(TestContext.Current.CancellationToken).ConfigureAwait(true);
    }

    [Fact]
    public async Task LevelCatalogListsLevelsByDifficultyThenNameAndServesThemById()
    {
        await AddLevelAsync("zeta", "Zeta", 1);
        await AddLevelAsync("alpha", "Alpha", 1);
        await AddLevelAsync("hard", "Hard", 99);

        var summaries = await fixture.Client.GetFromJsonAsync<LevelSummaryDto[]>("/api/game/levels", TestContext.Current.CancellationToken);
        Assert.NotNull(summaries);
        Assert.Equal(["alpha", "zeta", "hard"], summaries.Select(level => level.Id).Where(id => id is "alpha" or "zeta" or "hard"));

        var level = await fixture.Client.GetFromJsonAsync<JsonElement>("/api/game/levels/alpha", TestContext.Current.CancellationToken);
        Assert.Equal("Alpha", level.GetProperty("metadata").GetProperty("name").GetString());
        Assert.Equal(1, level.GetProperty("objects").GetArrayLength());
        Assert.Equal("Block", level.GetProperty("objects")[0].GetProperty("type").GetString());

        using var missing = await fixture.Client.GetAsync(new Uri("/api/game/levels/does-not-exist", UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task ShippedLevelFilesAreImportedIntoTheDatabaseOnce()
    {
        await using var scope = fixture.Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<GameDbContext>();
        Assert.True(await db.Levels.CountAsync(TestContext.Current.CancellationToken) >= 18);
        Assert.True(await db.JourneyLevels.AnyAsync(level => level.Id == "aube-des-dunes", TestContext.Current.CancellationToken));
        Assert.False(await db.JourneyLevels.AnyAsync(level => level.Id == "broken-level", TestContext.Current.CancellationToken));

        var seeder = scope.ServiceProvider.GetRequiredService<GameContentSeeder>();
        var before = await db.LevelObjects.CountAsync(TestContext.Current.CancellationToken);
        await seeder.SeedAsync(db, TestContext.Current.CancellationToken);
        Assert.Equal(before, await db.LevelObjects.CountAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task ScoresAreRankedAndPagedByTheDatabase()
    {
        var ct = TestContext.Current.CancellationToken;
        for (var index = 0; index < 5; index++)
        {
            using var response = await fixture.Client.PostAsJsonAsync("/api/game/scores",
                new SubmitScoreRequestDto("pager", "Pager", "paging-level", "Paging", index + 1, 80, 10 * index, 1), ct);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        var page = await fixture.Client.GetFromJsonAsync<ScoreDto[]>("/api/game/scores/level/paging-level?take=2&skip=1", ct);
        Assert.Equal([30, 20], page!.Select(score => score.Percentage));
        var huge = await fixture.Client.GetFromJsonAsync<ScoreDto[]>("/api/game/scores?take=100000", ct);
        Assert.True(huge!.Length <= 200);
    }

    [Fact]
    public async Task ProfilesAndScoresRoundTripAndScoresAreRankedPerLevel()
    {
        var ct = TestContext.Current.CancellationToken;
        using var created = await fixture.Client.PostAsJsonAsync("/api/game/profiles", new UpsertProfileRequestDto("Ranker", "hello"), ct);
        var profile = await created.Content.ReadFromJsonAsync<ProfileDto>(ct);
        Assert.NotNull(profile);

        var fetched = await fixture.Client.GetFromJsonAsync<ProfileDto>($"/api/game/profiles/{profile.Id}", ct);
        Assert.Equal("Ranker", fetched!.DisplayName);
        var all = await fixture.Client.GetFromJsonAsync<ProfileDto[]>("/api/game/profiles", ct);
        Assert.Contains(all!, candidate => candidate.Id == profile.Id);
        using var unknown = await fixture.Client.GetAsync(new Uri("/api/game/profiles/00000000000000000000000000000000", UriKind.Relative), ct);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);

        const string levelId = "ranking-level";
        foreach (var (attempts, percentage) in new[] { (5, 50), (2, 90), (1, 90) })
        {
            using var response = await fixture.Client.PostAsJsonAsync("/api/game/scores",
                new SubmitScoreRequestDto(profile.Id, "Ranker", levelId, "Ranking", attempts, 80, percentage, 2), ct);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        var ranked = await fixture.Client.GetFromJsonAsync<ScoreDto[]>($"/api/game/scores/level/{levelId}", ct);
        Assert.NotNull(ranked);
        Assert.Equal([90, 90, 50], ranked.Select(score => score.Percentage));
        Assert.Equal([1, 2, 5], ranked.Select(score => score.Attempts));
        Assert.All(ranked, score => Assert.False(score.IsVerified));
        var everything = await fixture.Client.GetFromJsonAsync<ScoreDto[]>("/api/game/scores", ct);
        Assert.True(everything!.Length >= 3);
        Assert.Empty((await fixture.Client.GetFromJsonAsync<ScoreDto[]>("/api/game/scores/level/empty-level", ct))!);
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
        api.Request.Path = "/api/game/scores";
        api.Response.Body = new MemoryStream();
        Assert.True(await handler.TryHandleAsync(api, new InvalidOperationException("boom"), TestContext.Current.CancellationToken));
        Assert.Equal(StatusCodes.Status500InternalServerError, api.Response.StatusCode);
        api.Response.Body.Position = 0;
        var problem = await JsonSerializer.DeserializeAsync<ProblemDetails>(api.Response.Body, WebJson, TestContext.Current.CancellationToken);
        Assert.Equal("An unexpected error occurred.", problem!.Title);
        Assert.DoesNotContain("boom", problem.Detail ?? "", StringComparison.Ordinal);

        var page = new DefaultHttpContext { RequestServices = services };
        page.Request.Path = "/jeux";
        Assert.False(await handler.TryHandleAsync(page, new InvalidOperationException(), TestContext.Current.CancellationToken));
    }

    [Fact]
    public void PresenceRulesNormalizeUntrustedInput()
    {
        Assert.Equal("unknown", PresenceRules.NormalizeLevelId("  "));
        Assert.Equal("lvl", PresenceRules.NormalizeLevelId(" lvl "));
        Assert.Equal("Invite", PresenceRules.NormalizePlayerName(""));
        Assert.Equal(32, PresenceRules.NormalizePlayerName(new string('x', 80)).Length);
        Assert.Equal("#22d3ee", PresenceRules.NormalizeColor(new string('#', 17)));
        Assert.Equal("#22d3ee", PresenceRules.NormalizeColor(" "));
        Assert.Equal("#ff0000", PresenceRules.NormalizeColor(" #ff0000 "));
        Assert.False(PresenceRules.AffectsCount(null));

        var now = DateTimeOffset.UnixEpoch;
        var presence = PresenceRules.NewPresence("c1", "lvl", " Ysé ", "bad-color-bad-color-bad", now);
        Assert.Equal("Ysé", presence.PlayerName);
        Assert.Equal("#22d3ee", presence.Color);
        Assert.True(PresenceRules.AffectsCount(presence));
        Assert.False(PresenceRules.AffectsCount(presence with { IsLevelComplete = true }));
    }

    [Fact]
    public void RegistryUpdateReturnsThePreviousStateAndFindsConnections()
    {
        var registry = new PlayerPresenceRegistry();
        var first = PresenceRules.NewPresence("a", "lvl", "A", "#fff", DateTimeOffset.UnixEpoch);
        registry.Join("a", first);

        var previous = registry.Update("a", first with { X = 5 });
        Assert.Equal(0, previous!.X);
        Assert.Equal(5, registry.Find("a")!.X);
        Assert.Equal("lvl", registry.LevelOf("a"));
        Assert.Null(registry.Find("zzz"));
        Assert.Null(registry.Remove("zzz").Player);
    }
}
