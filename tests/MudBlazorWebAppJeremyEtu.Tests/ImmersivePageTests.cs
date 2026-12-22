using System.Text.Json;
using Bunit;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;
using MudBlazor.Services;
using MudBlazorWebAppJeremyEtu.Client.Pages;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class ImmersivePageTests : BunitContext
{
    private readonly BunitJSModuleInterop _module;

    public ImmersivePageTests()
    {
        Services.AddMudServices();
        _module = JSInterop.SetupModule("./dist/immersive.js");
        _module.Mode = JSRuntimeMode.Loose;
        _module.Setup<JsonElement>("getGameSettings").SetResult(
            JsonSerializer.Deserialize<JsonElement>("""{"soundEnabled":true,"musicVolume":40,"sfxVolume":55,"quality":"high"}"""));
    }

    [Fact]
    public async Task MenuListsTheLevelsAndStartsTheSelectedOne()
    {
        var cut = await RenderWithStateAsync(State());

        Assert.Equal(2, cut.FindAll(".im-world").Count);
        await cut.FindAll(".im-world")[1].ClickAsync();
        await cut.Find(".im-level").ClickAsync();
        await cut.Find(".im-play").ClickAsync();

        Assert.Contains("playing", cut.Find(".immersive-root").ClassName, StringComparison.Ordinal);
        Assert.Equal("nova", Assert.Single(_module.Invocations["loadLevel"]).Arguments[0]);
        Assert.Single(_module.Invocations["restartLevel"]);
    }

    [Fact]
    public async Task ACrashOffersARetryAndAFinishedLevelReturnsToTheMenu()
    {
        var cut = await RenderWithStateAsync(State());
        await cut.Find(".im-play").ClickAsync();

        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State("\"isGameOver\":true,\"progress\":42")));
        Assert.Equal("42 %", cut.Find(".im-crash-percent").TextContent);
        await cut.Find(".im-crash .im-play").ClickAsync();
        Assert.Empty(cut.FindAll(".im-crash"));

        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(State("\"isLevelComplete\":true,\"progress\":100")));
        Assert.Contains("Niveau terminé", cut.Find(".im-banner").TextContent, StringComparison.Ordinal);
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

        Assert.Contains("playing", cut.Find(".immersive-root").ClassName, StringComparison.Ordinal);
        Assert.Contains("Plein écran", cut.Find("#immersive-settings .im-button").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnEngineThatFailsToStartCanBeRetried()
    {
        var start = _module.SetupVoid("initializeImmersiveGame", _ => true);
        start.SetException(new JSException("no gpu"));
        var cut = Render<Immersive>();
        cut.WaitForAssertion(() => Assert.Contains("no gpu", cut.Find(".im-banner[role=alert]").TextContent, StringComparison.Ordinal));

        start.SetVoidResult();
        await cut.Find(".im-banner .im-button").ClickAsync();
        cut.WaitForAssertion(() => Assert.Empty(cut.FindAll(".im-banner")));
        Assert.Equal(2, _module.Invocations["initializeImmersiveGame"].Count);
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

    private async Task<IRenderedComponent<Immersive>> RenderWithStateAsync(string state)
    {
        var cut = Render<Immersive>();
        cut.WaitForAssertion(() => Assert.Contains("40 %", cut.Find(".im-slider output").TextContent, StringComparison.Ordinal));
        await cut.InvokeAsync(() => cut.Instance.OnGameStateChanged(state)).ConfigureAwait(true);
        return cut;
    }

    private static string State(string hud = "\"progress\":0") => $$"""
        {
          "hud": { "levelId": "aurora", "levelName": "Aurora", "attempts": 1, {{hud}} },
          "levels": [ { "id": "aurora", "name": "Aurora", "difficulty": 1 }, { "id": "nova", "name": "Nova", "difficulty": 8 } ],
          "levelPresence": { "aurora": 2 },
          "onlinePlayers": [
            { "playerName": "Moi", "progress": 10, "isLocal": true },
            { "playerName": "Zoé", "progress": 60 }
          ],
          "leaderboard": [ { "playerName": "Zoé", "levelName": "Aurora", "percentage": 90 } ]
        }
        """;
}
