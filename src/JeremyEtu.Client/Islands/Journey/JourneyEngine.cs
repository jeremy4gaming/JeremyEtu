using JeremyEtu.Client.Interop;
using JeremyEtu.Client.Islands.Journey.Models;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;
using Microsoft.JSInterop.Infrastructure;

namespace JeremyEtu.Client.Islands.Journey;

/// <summary>Typed access to <c>dist/journey.js</c>, the only place that knows the names of its functions.</summary>
internal sealed class JourneyEngine(IJSRuntime js, ILogger logger) : IAsyncDisposable
{
    private readonly ScriptModule _module = new(js, logger, "./dist/journey.js", "initialize", "dispose");

    public Task<ScriptResult<bool>> LoadAsync() => _module.LoadAsync();

    // ------------------------------------------------------------------ scene
    public Task<ScriptResult<JourneyStart>> InitializeAsync(ElementReference stage, object callbacks, ElementReference hud) =>
        _module.CallAsync<JourneyStart>("initialize", stage, callbacks, hud);

    public Task<ScriptResult<IJSVoidResult>> SelectLevelAsync(string levelId) => _module.RunAsync("selectLevel", levelId);

    // ------------------------------------------------------------------ settings
    public async Task<JourneySettings?> GetSettingsAsync() => (await _module.CallAsync<JourneySettings>("getSettings").ConfigureAwait(false)).Value;

    public Task ApplySettingsAsync(JourneySettingsPatch patch) => _module.SendAsync("applySettings", patch);

    public Task ToggleFullscreenAsync() => _module.SendAsync("toggleFullscreen");

    // ------------------------------------------------------------------ run
    /// <summary>Libre or Zen, in the selected landscape. Returns whether the run has started.</summary>
    /// <param name="mode">Any but the Voyage.</param>
    /// <param name="playerName">Name shown to the other players.</param>
    /// <param name="seed">Terrain to ride again; null draws a new one.</param>
    public Task<ScriptResult<bool>> StartAsync(JourneyMode mode, string playerName, uint? seed) =>
        _module.CallAsync<bool>("start", mode, playerName, seed);

    /// <summary>Prepares the landscapes from this chapter to the last one, then starts. Returns whether the run has started.</summary>
    public Task<ScriptResult<bool>> StartVoyageAsync(string chapterId, string playerName) =>
        _module.CallAsync<bool>("startVoyage", chapterId, playerName);

    // These four only ask: the engine answers with SetPaused, OnPhotoMode and OnRunSummary, as it does for the keyboard.
    public Task TogglePauseAsync() => _module.SendAsync("togglePause");

    /// <summary>From the pause of a run of Libre.</summary>
    public Task RestartAsync() => _module.SendAsync("restart");

    public Task EnterPhotoAsync() => _module.SendAsync("enterPhoto");

    public Task EndRunAsync() => _module.SendAsync("endRun");

    // ------------------------------------------------------------------ progression
    public async Task<JourneyProgress?> GetProgressAsync() => (await _module.CallAsync<JourneyProgress>("getProgress").ConfigureAwait(false)).Value;

    public async Task<CollectionView?> GetCollectionAsync() => (await _module.CallAsync<CollectionView>("getCollection").ConfigureAwait(false)).Value;

    public Task SwapMissionAsync(string missionId) => _module.SendAsync("swapMission", missionId);

    public Task EquipAsync(string cosmeticId) => _module.SendAsync("equipCosmetic", cosmeticId);

    public ValueTask DisposeAsync() => _module.DisposeAsync();
}
