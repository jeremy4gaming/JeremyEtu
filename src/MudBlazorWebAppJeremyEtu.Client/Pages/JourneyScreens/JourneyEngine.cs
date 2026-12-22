using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;
using Microsoft.JSInterop.Infrastructure;
using MudBlazorWebAppJeremyEtu.Client.Interop;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;

/// <summary>Typed access to <c>dist/journey.js</c>, the only place that knows the names of its functions.</summary>
internal sealed class JourneyEngine(IJSRuntime js) : IAsyncDisposable
{
    private readonly ScriptModule _module = new(js, "./dist/journey.js", "initialize", "dispose");

    public Task<ScriptResult<bool>> LoadAsync() => _module.LoadAsync();

    // ------------------------------------------------------------------ scene
    public Task<ScriptResult<List<JourneyLevel>>> InitializeAsync(ElementReference stage, object callbacks, ElementReference hud) =>
        _module.CallAsync<List<JourneyLevel>>("initialize", stage, callbacks, hud);

    public Task<ScriptResult<IJSVoidResult>> SelectLevelAsync(string levelId) => _module.RunAsync("selectLevel", levelId);

    public Task SetArtSettingAsync(string name, double value) => _module.SendAsync("setArtSetting", name, value);

    // ------------------------------------------------------------------ settings
    public async Task<JourneySettings?> GetSettingsAsync() => (await _module.CallAsync<JourneySettings>("getSettings").ConfigureAwait(false)).Value;

    public Task ApplySettingsAsync(JourneySettingsPatch patch) => _module.SendAsync("applySettings", patch);

    // ------------------------------------------------------------------ run
    /// <summary>Must precede a start; ignored by the engine during a run.</summary>
    public Task SetModeAsync(JourneyMode mode) => _module.SendAsync("setMode", mode);

    /// <summary>Starts a run in the chosen mode.</summary>
    /// <param name="playerName">Name shown to the other players.</param>
    /// <param name="seed">Terrain to ride again; null draws a new one.</param>
    public Task<ScriptResult<bool>> StartAsync(string playerName, long? seed) => _module.CallAsync<bool>("start", playerName, seed);

    public Task<ScriptResult<bool>> StartVoyageAsync(string chapterId, string playerName) => _module.CallAsync<bool>("startVoyage", chapterId, playerName);

    /// <summary>Returns whether the run is now paused, or null when the engine did not answer.</summary>
    public async Task<bool?> TogglePauseAsync() => (await _module.CallAsync<bool?>("togglePause").ConfigureAwait(false)).Value;

    public async Task<bool> EnterPhotoAsync() => (await _module.CallAsync<bool>("enterPhoto").ConfigureAwait(false)).Value;

    public Task EndRunAsync() => _module.SendAsync("endRun");

    // ------------------------------------------------------------------ progression
    public async Task<MetaView?> GetMetaAsync() => MetaView.Parse((await _module.CallAsync<JsonElement>("getMeta").ConfigureAwait(false)).Value);

    public async Task<CollectionData?> GetCollectionAsync() => CollectionData.Parse((await _module.CallAsync<JsonElement>("getCollection").ConfigureAwait(false)).Value);

    public Task SwapMissionAsync(string missionId) => _module.SendAsync("swapMission", missionId);

    public Task EquipAsync(CosmeticItem item) => _module.SendAsync("equipCosmetic", item.Slot, item.Id);

    public Task MarkEpilogueSeenAsync() => _module.SendAsync("markEpilogueSeen");

    public ValueTask DisposeAsync() => _module.DisposeAsync();
}
