using System.Text.Json;
using Bunit;
using JeremyEtu.Client.Islands.Immersive;
using JeremyEtu.Client.Islands.Immersive.Models;
using Microsoft.JSInterop;

namespace JeremyEtu.Tests;

public sealed class ImmersiveIslandTests : BunitContext
{
    private readonly BunitJSModuleInterop _module;

    public ImmersiveIslandTests()
    {
        _module = JSInterop.SetupModule("./dist/immersive.js");
        _module.Mode = JSRuntimeMode.Loose;
    }

    [Fact]
    public async Task TheMenuShowsTheCoursesOfThePageUntilTheEngineAnswers()
    {
        _module.SetupVoid("initializeImmersiveGame", _ => true);
        IReadOnlyList<GameLevel> levels = [new() { Id = "aurora", Name = "Aurora", Difficulty = 1 }, new() { Id = "nova", Name = "Nova", Difficulty = 8 }];
        var cut = Render<ImmersiveIsland>(p => p.Add(c => c.Levels, levels));
        Assert.Equal("Aurora", cut.Find(".im-course h2").TextContent);
        Assert.Equal(2, cut.FindAll(".im-pad:disabled").Count);
        Assert.Equal("Chargement", cut.Find(".im-play:disabled b").TextContent);
        Assert.Same(levels, Assert.Single(_module.Invocations["initializeImmersiveGame"]).Arguments[1]);

        await SendAsync(cut, State(level: "nova"));
        Assert.Equal("Nova", cut.Find(".im-course h2").TextContent);
        Assert.Equal("Difficile · 2 sur 3", cut.Find(".im-overline").TextContent);
        Assert.Empty(cut.FindAll(".im-pad:disabled"));
        Assert.Equal("Jouer", cut.Find(".im-play:enabled b").TextContent);
    }

    [Fact]
    public async Task TheMenuAsksTheEngineForACourseThenForARun()
    {
        var cut = await RenderAsync(State());
        await cut.FindAll(".im-pad")[1].ClickAsync();
        await cut.Find(".im-controls button[aria-label='Course suivante']").ClickAsync();
        await cut.Find(".im-controls button[aria-label='Course précédente']").ClickAsync();
        await cut.Find(".im-play").ClickAsync();

        Assert.Equal("nova", Assert.Single(_module.Invocations["loadLevel"]).Arguments[0]);
        Assert.Equal([1, -1], _module.Invocations["stepCourse"].Select(call => call.Arguments[0]));
        Assert.Single(_module.Invocations["restartLevel"]);
        Assert.Equal("Aurora", cut.Find(".im-course h2").TextContent);
    }

    [Fact]
    public async Task TheMenuShowsWhatThePlayerHasDoneOnEachCourse()
    {
        var cut = await RenderAsync(State());
        Assert.Contains("Record : 42 %", cut.Find(".im-facts").TextContent, StringComparison.Ordinal);
        Assert.Equal("1", cut.Find(".im-course .im-coins").GetAttribute("data-found"));
        Assert.Equal(["1. Aurora, record : 42 %, d’autres joueurs sont là", "2. Nova", "3. Zenith, record : 100 %"],
            cut.FindAll(".im-pad").Select(pad => pad.GetAttribute("aria-label")));
        Assert.Equal("3", cut.Find(".im-pad.is-done").TextContent.Trim());
        Assert.Equal("1", cut.Find(".im-pad[aria-current]").TextContent.Trim());
    }

    [Fact]
    public async Task TheMenuTellsWhoIsThereWithoutCountingThePlayer()
    {
        var cut = await RenderAsync(State());
        Assert.Contains("Un autre joueur est là", cut.Find(".im-facts").TextContent, StringComparison.Ordinal);
        Assert.Single(cut.FindAll(".im-live"));

        await SendAsync(cut, State().Replace("\"aurora\": 2", "\"aurora\": 1", StringComparison.Ordinal));
        Assert.Contains("Trois robots", cut.Find(".im-facts").TextContent, StringComparison.Ordinal);
        Assert.Empty(cut.FindAll(".im-live"));
    }

    [Theory]
    [InlineData("course", "n’a pas pu être chargée")]
    [InlineData("multiplayer", "Multijoueur indisponible")]
    public async Task TheMenuSaysWhatIsMissing(string notice, string sentence)
    {
        var cut = await RenderAsync(State(notice: notice));
        Assert.Contains(sentence, cut.Find(".im-facts").TextContent, StringComparison.Ordinal);
        Assert.Single(cut.FindAll(".im-play:enabled"));
    }

    [Fact]
    public async Task NothingCoversARun()
    {
        var cut = await RenderAsync(State(phase: "running"));
        Assert.Empty(cut.FindAll(".im-screen"));
        await SendAsync(cut, State(phase: "crashed"));
        Assert.Empty(cut.FindAll(".im-screen"));
    }

    [Fact]
    public async Task APauseLeadsBackToTheRunToItsStartOrToTheMenu()
    {
        var cut = await RenderAsync(State(phase: "paused", run: "\"progress\": 42"));
        Assert.Equal("Pause", cut.Find(".im-halt h2").TextContent);
        await cut.Find(".im-halt .im-play").ClickAsync();
        await cut.FindAll(".im-choices button")[0].ClickAsync();
        await cut.FindAll(".im-choices button")[^1].ClickAsync();
        Assert.Single(_module.Invocations["togglePause"]);
        Assert.Single(_module.Invocations["restartLevel"]);
        Assert.Single(_module.Invocations["returnToLobby"]);
    }

    [Fact]
    public async Task ACrashThatWaitsForThePlayerTellsHowFarTheyWent()
    {
        var cut = await RenderAsync(State(phase: "stopped", run: "\"progress\": 42, \"attempts\": 3"));
        Assert.Equal("42 %", cut.Find(".im-halt h2").TextContent);
        Assert.Equal("Aurora · 3 essais", cut.Find(".im-halt p").TextContent);
        await cut.Find(".im-halt .im-play").ClickAsync();
        Assert.Single(_module.Invocations["restartLevel"]);

        await SendAsync(cut, State(phase: "stopped", run: "\"progress\": 43, \"isRecord\": true"));
        Assert.Equal("Nouveau record", cut.Find(".im-halt p").TextContent);
    }

    [Fact]
    public async Task TheEndOfACourseShowsTheRankingAndLeadsToTheNextOne()
    {
        var cut = await RenderAsync(State(phase: "finished", run: "\"progress\": 100, \"attempts\": 1"));
        Assert.Equal("Gagné !", cut.Find(".im-finish h2").TextContent);
        Assert.Equal("Aurora · 1 essai", cut.Find(".im-finish p").TextContent.Trim());
        Assert.Equal(["2 essais", "1 essai"], cut.FindAll(".im-finish li span").Select(tries => tries.TextContent));
        Assert.StartsWith("Ada", cut.Find(".im-finish li[aria-current]").TextContent, StringComparison.Ordinal);
        Assert.Equal("Nova", cut.Find(".im-play small").TextContent);
        await cut.Find(".im-play").ClickAsync();
        Assert.Single(_module.Invocations["playNext"]);

        await SendAsync(cut, State(phase: "finished", level: "zenith", run: "\"place\": 2"));
        Assert.Equal("2e à l’arrivée", cut.Find(".im-finish h2").TextContent);
        Assert.Equal("Rejouer", cut.Find(".im-play b").TextContent);
        Assert.DoesNotContain("Rejouer", cut.Find(".im-choices").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task EveryButtonThatOpensAPanelHasItsPanel()
    {
        foreach (var phase in new[] { "lobby", "paused", "finished" })
        {
            var cut = await RenderAsync(State(phase: phase));
            var opened = cut.FindAll("[command=show-modal]").Select(button => button.GetAttribute("commandfor")).ToArray();
            Assert.NotEmpty(opened);
            Assert.All(opened, id => Assert.Single(cut.FindAll($"dialog#{id}")));
        }
    }

    [Fact]
    public async Task SettingsAreForwardedToTheEngine()
    {
        var cut = await RenderAsync(State());
        await cut.FindAll(".im-slider input")[0].InputAsync("150");
        await cut.FindAll(".im-slider input")[1].InputAsync("25");
        await cut.FindAll(".im-segment input")[0].ChangeAsync("performance");
        await cut.FindAll(".im-switch input")[1].ChangeAsync(true);
        await cut.Find(".im-button").ClickAsync();
        await cut.Find(".im-color").ClickAsync();
        await cut.Find(".im-sound").ClickAsync();

        Assert.Equal(1d, Assert.Single(_module.Invocations["setMusicVolume"]).Arguments[0]);
        Assert.Equal(0.25d, Assert.Single(_module.Invocations["setSfxVolume"]).Arguments[0]);
        Assert.Equal("\"performance\"", JsonSerializer.Serialize(Assert.Single(_module.Invocations["setQuality"]).Arguments[0]));
        Assert.Equal(true, Assert.Single(_module.Invocations["setReducedEffects"]).Arguments[0]);
        Assert.Equal(false, Assert.Single(_module.Invocations["setSoundEnabled"]).Arguments[0]);
        Assert.Single(_module.Invocations["toggleFullscreen"]);
        Assert.Equal("#22d3ee", Assert.Single(_module.Invocations["buyCubeColor"]).Arguments[0]);
        Assert.Equal(["100 %", "25 %"], cut.FindAll(".im-slider output").Select(volume => volume.TextContent));
        Assert.Equal("false", cut.Find(".im-sound").GetAttribute("aria-pressed"));
    }

    [Fact]
    public async Task TheNameOfTheLastVisitIsProposedAndNeverComesBackOnceErased()
    {
        var cut = await RenderAsync(State());
        Assert.Equal("Ada", cut.Find(".im-name input").GetAttribute("value"));

        await cut.Find(".im-name input").InputAsync("");
        await SendAsync(cut, State());
        Assert.Equal("", cut.Find(".im-name input").GetAttribute("value"));
        Assert.Equal("", Assert.Single(_module.Invocations["setPlayerName"]).Arguments[0]);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ThePageSurvivesAnEngineOrCircuitThatDropsMidGame(bool circuitLost)
    {
        Exception failure = circuitLost ? new JSDisconnectedException("circuit lost") : new JSException("engine lost");
        _module.SetupVoid("restartLevel").SetException(failure);
        var cut = await RenderAsync(State());
        await cut.Find(".im-play").ClickAsync();
        Assert.Equal("Jouer", cut.Find(".im-play b").TextContent);
    }

    [Fact]
    public async Task AnEngineThatFailsToStartCanBeRetried()
    {
        var start = _module.SetupVoid("initializeImmersiveGame", _ => true);
        start.SetException(new JSException("no gpu"));
        var cut = Render<ImmersiveIsland>();
        cut.WaitForAssertion(() => Assert.Contains("no gpu", cut.Find("[role=alert]").TextContent, StringComparison.Ordinal));

        start.SetVoidResult();
        await cut.Find(".im-play").ClickAsync();
        cut.WaitForAssertion(() => Assert.Empty(cut.FindAll("[role=alert]")));
        Assert.Equal(2, _module.Invocations["initializeImmersiveGame"].Count);
    }

    private async Task<IRenderedComponent<ImmersiveIsland>> RenderAsync(string state)
    {
        var cut = Render<ImmersiveIsland>();
        await SendAsync(cut, state).ConfigureAwait(true);
        return cut;
    }

    private static Task SendAsync(IRenderedComponent<ImmersiveIsland> cut, string state) =>
        cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(state));

    private static string State(string phase = "lobby", string level = "aurora", string run = "\"progress\": 0", string notice = "") => $$"""
        {
          "run": { "levelId": "{{level}}", "phase": "{{phase}}", {{run}} },
          "levels": [
            { "id": "aurora", "name": "Aurora", "difficulty": 1, "best": 42, "coins": 1 },
            { "id": "nova", "name": "Nova", "difficulty": 8 },
            { "id": "zenith", "name": "Zenith", "difficulty": 10, "best": 100, "coins": 3 }
          ],
          "notice": "{{notice}}",
          "levelPresence": { "aurora": 2 },
          "playerName": "Ada",
          "leaderboard": [ { "playerName": "Ada", "attempts": 2, "percentage": 90 }, { "playerName": "Bob", "attempts": 1, "percentage": 80 } ]
        }
        """;
}
