using System.Text.Json;
using Bunit;
using JeremyEtu.Client.Islands.Immersive;
using JeremyEtu.Client.Islands.Immersive.Models;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace JeremyEtu.Tests;

public sealed class ImmersiveIslandTests : BunitContext
{
    private readonly BunitJSModuleInterop _module;

    public ImmersiveIslandTests()
    {
        _module = JSInterop.SetupModule("./dist/immersive.js");
        _module.Mode = JSRuntimeMode.Loose;
        _module.Setup<JsonElement>("getGameSettings").SetResult(
            JsonSerializer.Deserialize<JsonElement>("""{"soundEnabled":true,"musicVolume":40,"sfxVolume":55,"quality":"high"}"""));
    }

    [Fact]
    public async Task TheMenuShowsTheCoursesOfThePageUntilTheEngineAnswers()
    {
        _module.SetupVoid("initializeImmersiveGame", _ => true);
        IReadOnlyList<GameLevel> levels = [new() { Id = "aurora", Name = "Aurora", Difficulty = 1 }, new() { Id = "nova", Name = "Nova", Difficulty = 8 }];
        var cut = Render<ImmersiveIsland>(p => p.Add(c => c.Levels, levels));
        Assert.Equal("Aurora", cut.Find(".im-course h2").TextContent);
        Assert.Equal(2, cut.FindAll(".im-world").Count);
        Assert.True(cut.Find(".im-choices").HasAttribute("disabled"));
        Assert.Equal("Chargement", cut.Find(".im-play b").TextContent);
        Assert.Same(levels, Assert.Single(_module.Invocations["initializeImmersiveGame"]).Arguments[1]);

        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State()));
        Assert.False(cut.Find(".im-choices").HasAttribute("disabled"));
        Assert.Equal("Jouer", cut.Find(".im-play b").TextContent);
    }

    [Fact]
    public async Task MenuListsTheLevelsAndStartsTheSelectedOne()
    {
        var cut = await RenderWithStateAsync(State());

        Assert.Equal(2, cut.FindAll(".im-world").Count);
        await cut.FindAll(".im-world")[1].ClickAsync();
        await cut.Find(".im-level").ClickAsync();
        await cut.Find(".im-play").ClickAsync();

        Assert.Empty(cut.FindAll(".im-menu"));
        Assert.Equal("nova", Assert.Single(_module.Invocations["loadLevel"]).Arguments[0]);
        Assert.Single(_module.Invocations["restartLevel"]);
    }

    [Fact]
    public async Task ACrashOffersARetryAndAFinishedLevelReturnsToTheMenu()
    {
        var cut = await RenderWithStateAsync(State());
        await cut.Find(".im-play").ClickAsync();

        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State("\"isGameOver\":true,\"progress\":42")));
        Assert.Equal("42 %", cut.Find(".im-crash-percent").TextContent);
        Assert.True(cut.Find(".im-hud button[aria-label=Pause]").HasAttribute("disabled"));
        await cut.Find(".im-crash .im-play").ClickAsync();
        Assert.False(cut.Find(".im-hud button[aria-label=Pause]").HasAttribute("disabled"));
        Assert.Empty(cut.FindAll(".im-crash"));

        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State("\"isLevelComplete\":true,\"progress\":100")));
        Assert.Contains("Niveau terminé", cut.Find(".im-banner").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheButtonIsExplainedOnceForEachVehicle()
    {
        var cut = await RenderWithStateAsync(State());
        Assert.Empty(cut.FindAll(".im-tip"));
        await cut.Find(".im-play").ClickAsync();

        foreach (var (vehicle, tip) in new[] { ("Cube", "sauter"), ("Ship", "monter"), ("Ball", "changer de côté"), ("Dart", "monter") })
        {
            await Ride(vehicle, attempt: 1);
            Assert.Contains(tip, cut.Find(".im-tip").TextContent, StringComparison.Ordinal);
        }

        await Ride("Ship", attempt: 1);
        Assert.Empty(cut.FindAll(".im-tip"));
        await Ride("Dart", attempt: 2);
        Assert.Empty(cut.FindAll(".im-tip"));

        Task Ride(string vehicle, int attempt) => cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(
            State($"\"vehicle\":\"{vehicle}\"").Replace("\"attempts\": 1,", $"\"attempts\": {attempt},", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task SettingsAreForwardedToTheEngineAndPauseTheRun()
    {
        var cut = await RenderWithStateAsync(State());
        await cut.Find(".im-play").ClickAsync();
        await cut.Find(".im-hud button[aria-controls=immersive-settings]").ClickAsync();

        await cut.FindAll(".im-slider input")[0].InputAsync("150");
        await cut.FindAll(".im-slider input")[1].InputAsync("25");
        await cut.FindAll(".im-segment input")[0].ChangeAsync("performance");
        await cut.FindAll(".im-switch input")[1].ChangeAsync(true);
        await cut.Find(".im-color").ClickAsync();

        Assert.Single(_module.Invocations["togglePause"]);
        Assert.Equal(1d, Assert.Single(_module.Invocations["setMusicVolume"]).Arguments[0]);
        Assert.Equal(0.25d, Assert.Single(_module.Invocations["setSfxVolume"]).Arguments[0]);
        Assert.Equal("\"performance\"", JsonSerializer.Serialize(Assert.Single(_module.Invocations["setQuality"]).Arguments[0]));
        Assert.Equal(true, Assert.Single(_module.Invocations["setReducedEffects"]).Arguments[0]);
        Assert.Single(_module.Invocations["buyCubeColor"]);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ThePageSurvivesAnEngineOrCircuitThatDropsMidGame(bool circuitLost)
    {
        Exception failure = circuitLost ? new JSDisconnectedException("circuit lost") : new JSException("engine lost");
        _module.SetupVoid("restartLevel").SetException(failure);
        _module.Setup<bool>("toggleFullscreen").SetException(failure);
        var cut = await RenderWithStateAsync(State());

        await cut.Find(".im-play").ClickAsync();
        await cut.Find("#immersive-settings .im-button").ClickAsync();

        Assert.Empty(cut.FindAll(".im-menu"));
        Assert.Contains("Plein écran", cut.Find("#immersive-settings .im-button").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnEngineThatFailsToStartCanBeRetried()
    {
        var start = _module.SetupVoid("initializeImmersiveGame", _ => true);
        start.SetException(new JSException("no gpu"));
        var cut = Render<ImmersiveIsland>();
        cut.WaitForAssertion(() => Assert.Contains("no gpu", cut.Find(".im-banner[role=alert]").TextContent, StringComparison.Ordinal));

        start.SetVoidResult();
        await cut.Find(".im-banner .im-button").ClickAsync();
        cut.WaitForAssertion(() => Assert.Empty(cut.FindAll(".im-banner")));
        Assert.Equal(2, _module.Invocations["initializeImmersiveGame"].Count);
    }

    [Fact]
    public async Task ACourseThatFailsToDownloadBringsTheMenuBackWithTheReason()
    {
        var cut = await RenderWithStateAsync(State());
        await cut.Find(".im-play").ClickAsync();

        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State(notice: "course")));
        Assert.Contains("n’a pas pu être chargée", cut.Find(".im-course [role=status]").TextContent, StringComparison.Ordinal);

        await cut.Find(".im-play").ClickAsync();
        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State(notice: "multiplayer")));
        Assert.Empty(cut.FindAll(".im-menu"));
    }

    [Fact]
    public async Task AStateReceivedWhileBrowsingKeepsTheChosenTab()
    {
        var cut = await RenderWithStateAsync(State());
        await cut.FindAll(".im-world")[1].ClickAsync();
        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State()));
        Assert.Contains("Difficile", cut.Find(".im-world.selected").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task OnlinePlayersAreRankedByProgress()
    {
        var cut = await RenderWithStateAsync(State());
        await cut.Find(".im-play").ClickAsync();
        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State("\"progress\":10")));

        Assert.Equal("2/2", cut.Find(".im-race header b").TextContent);
        Assert.StartsWith("Zoé", cut.Find(".im-race li strong").TextContent, StringComparison.Ordinal);
        Assert.Contains("Zoé", cut.Find("#immersive-settings .im-list").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheRankingTellsHowManyTriesEachPlayerNeeded()
    {
        var cut = await RenderWithStateAsync(State());
        Assert.Equal(["2 essais", "1 essai"], cut.FindAll("#immersive-settings .is-ranked span").Select(tries => tries.TextContent));
    }

    [Fact]
    public async Task TheNameOfTheLastVisitIsProposedAndNeverComesBackOnceErased()
    {
        var cut = await RenderWithStateAsync(State());
        Assert.Equal("Moi", cut.Find(".im-player input").GetAttribute("value"));

        await cut.Find(".im-player input").InputAsync("");
        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State()));
        Assert.Equal("", cut.Find(".im-player input").GetAttribute("value"));
        Assert.Equal("", Assert.Single(_module.Invocations["setPlayerName"]).Arguments[0]);
    }

    [Fact]
    public async Task RobotsAreNamedAsSuchAndRankedBehindAPlayerAtTheSamePoint()
    {
        var state = State("\"progress\":10").Replace(
            "\"leaderboard\"",
            """
            "robots": [ { "playerName": "Vega", "progress": 10, "isRobot": true }, { "playerName": "Pixo", "progress": 30, "isRobot": true } ],
            "leaderboard"
            """,
            StringComparison.Ordinal);
        var cut = await RenderWithStateAsync(state);
        await cut.Find(".im-play").ClickAsync();
        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(state));

        Assert.Equal(["Zoé", "Pixo", "Moi (toi)", "Vega"], cut.FindAll(".im-race li strong").Select(name => name.TextContent));
        Assert.Equal(2, cut.FindAll(".im-race li small").Count);
        Assert.DoesNotContain("Vega", cut.Find("#immersive-settings .im-list").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheMenuTellsWhoIsThereWithoutCountingThePlayer()
    {
        var cut = await RenderWithStateAsync(State());
        Assert.Contains("Un autre joueur", cut.Find(".im-course").TextContent, StringComparison.Ordinal);

        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State().Replace("\"aurora\": 2", "\"aurora\": 1", StringComparison.Ordinal)));
        Assert.Contains("trois robots", cut.Find(".im-course").TextContent, StringComparison.Ordinal);
        Assert.Empty(cut.FindAll(".im-live"));
    }

    [Theory]
    [InlineData(1, 1)]
    [InlineData(2, 1)]
    [InlineData(5, 3)]
    [InlineData(10, 5)]
    [InlineData(0, 1)]
    public void EveryDifficultyLightsAtLeastOneDot(int difficulty, int dots) =>
        Assert.Equal(dots, new GameLevel { Difficulty = difficulty }.Dots);

    private async Task<IRenderedComponent<ImmersiveIsland>> RenderWithStateAsync(string state)
    {
        var cut = Render<ImmersiveIsland>();
        cut.WaitForAssertion(() => Assert.Contains("40 %", cut.Find(".im-slider output").TextContent, StringComparison.Ordinal));
        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(state)).ConfigureAwait(true);
        return cut;
    }

    private static string State(string hud = "\"progress\":0", string notice = "") => $$"""
        {
          "hud": { "levelId": "aurora", "levelName": "Aurora", "attempts": 1, {{hud}} },
          "levels": [ { "id": "aurora", "name": "Aurora", "difficulty": 1 }, { "id": "nova", "name": "Nova", "difficulty": 8 } ],
          "notice": "{{notice}}",
          "levelPresence": { "aurora": 2 },
          "onlinePlayers": [
            { "playerName": "Moi", "progress": 10, "isLocal": true },
            { "playerName": "Zoé", "progress": 60 }
          ],
          "playerName": "Moi",
          "leaderboard": [ { "playerName": "Zoé", "attempts": 2, "percentage": 90 }, { "playerName": "Bob", "attempts": 1, "percentage": 80 } ]
        }
        """;
}
