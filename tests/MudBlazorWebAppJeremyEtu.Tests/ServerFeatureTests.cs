using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Levels;
using MudBlazorWebAppJeremyEtu.Features.Presence;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Storage;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class ServerFeatureTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);

    private static string LevelJson(string id, string name, int difficulty) => $$"""
        {"metadata":{"id":"{{id}}","name":"{{name}}","author":"Test","version":"1.0.0","difficulty":{{difficulty}},"length":12.5,"theme":"Coast","isPublished":true,"updatedAtUtc":"2026-06-15T10:04:00+00:00"},
         "objects":[{"id":"g1","type":"Block","x":0,"y":-1,"width":4,"height":2,"rotation":0,"color":"#fff","solid":true,"payload":"","zIndex":0}]}
        """;

    [Fact]
    public async Task LevelCatalogListsLevelsByDifficultyThenNameAndServesThemById()
    {
        var folder = Path.Combine(fixture.StorageRoot, "levels");
        Directory.CreateDirectory(folder);
        await File.WriteAllTextAsync(Path.Combine(folder, "zeta.json"), LevelJson("zeta", "Zeta", 1), TestContext.Current.CancellationToken);
        await File.WriteAllTextAsync(Path.Combine(folder, "alpha.json"), LevelJson("alpha", "Alpha", 1), TestContext.Current.CancellationToken);
        await File.WriteAllTextAsync(Path.Combine(folder, "hard.json"), LevelJson("hard", "Hard", 5), TestContext.Current.CancellationToken);

        var summaries = await fixture.Client.GetFromJsonAsync<LevelSummaryDto[]>("/api/game/levels", TestContext.Current.CancellationToken);
        Assert.NotNull(summaries);
        Assert.Equal(["alpha", "zeta", "hard"], summaries.Select(level => level.Id));

        var level = await fixture.Client.GetFromJsonAsync<JsonElement>("/api/game/levels/alpha", TestContext.Current.CancellationToken);
        Assert.Equal("Alpha", level.GetProperty("metadata").GetProperty("name").GetString());
        Assert.Equal(1, level.GetProperty("objects").GetArrayLength());

        using var missing = await fixture.Client.GetAsync("/api/game/levels/does-not-exist", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task LevelCatalogIsEmptyWhenTheFolderDoesNotExist()
    {
        var root = Path.Combine(Path.GetTempPath(), "JeremyEtu.Tests", Guid.NewGuid().ToString("N"));
        var paths = new GameStoragePaths(new StubEnvironment(root), Options.Create(new GameStorageOptions { ContentPath = "nowhere" }));
        var catalog = new LevelCatalog(paths);

        Assert.Empty(await catalog.GetAllAsync(TestContext.Current.CancellationToken));
        Assert.Null(await catalog.GetByIdAsync("anything", TestContext.Current.CancellationToken));
        Assert.EndsWith("levels", paths.LevelsDirectory, StringComparison.Ordinal);
        Assert.EndsWith("game.db", paths.DatabasePath, StringComparison.Ordinal);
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
        using var unknown = await fixture.Client.GetAsync("/api/game/profiles/00000000000000000000000000000000", ct);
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
        using var missing = await fixture.Client.GetAsync("/api/journey/levels/never-existed", ct);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        using var broken = await fixture.Client.GetAsync("/api/journey/levels/broken-level", ct);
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

    private sealed class StubEnvironment(string root) : Microsoft.Extensions.Hosting.IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Test";
        public string ApplicationName { get; set; } = "Test";
        public string ContentRootPath { get; set; } = root;
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = new Microsoft.Extensions.FileProviders.NullFileProvider();
    }
}
