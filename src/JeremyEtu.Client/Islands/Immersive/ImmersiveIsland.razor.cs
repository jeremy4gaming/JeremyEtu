using System.Text.Json;
using JeremyEtu.Client.Interop;
using JeremyEtu.Client.Islands.Immersive.Models;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace JeremyEtu.Client.Islands.Immersive;

/// <summary>Immersive: the engine runs the game, this page shows what it says and forwards the player's choices.</summary>
public sealed partial class ImmersiveIsland(IJSRuntime js, ILogger<ImmersiveIsland> logger)
{
    private readonly ScriptModule _game = new(js, logger, "./dist/immersive.js", "initializeImmersiveGame", "disposeImmersiveGame");
    private DotNetObjectReference<ImmersiveIsland>? _callbacks;
    private bool _disposed;
    private string? _loadError;

    /// <summary>The engine has answered; until then, the menu only shows the courses.</summary>
    private bool _ready;
    private GameState _state = new();
    private string? _playerName;

    /// <summary>The courses, known by the server: the menu shows them without waiting for the engine.</summary>
    [Parameter, EditorRequired]
    public IReadOnlyList<GameLevel> Levels { get; set; } = [];

    protected override void OnInitialized() => _state = new() { Levels = Levels };

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (!firstRender) return;
        await InitializeAsync();
        if (!_disposed) StateHasChanged();
    }

    public async ValueTask DisposeAsync()
    {
        _disposed = true;
        await _game.DisposeAsync();
        _callbacks?.Dispose();
    }

    private async Task InitializeAsync()
    {
        _loadError = null;
        var game = await _game.LoadAsync();
        if (game.Ok)
        {
            _callbacks ??= DotNetObjectReference.Create(this);
            var start = await _game.RunAsync("initializeImmersiveGame", _callbacks, Levels);
            if (start.Failed) _loadError = start.Error;
        }
        else if (game.Failed)
        {
            _loadError = game.Error;
        }
    }

    // ------------------------------------------------------------------ engine → page
    [JSInvokable]
    public Task OnGameStateChanged(string payload) => _disposed ? Task.CompletedTask : InvokeAsync(() =>
    {
        _state = JsonSerializer.Deserialize(payload, ImmersiveJsonContext.Default.GameState) ?? _state;
        _ready = true;
        // The engine only knows the name of the last visit: after that, the player is typing it here.
        _playerName ??= _state.PlayerName;
        StateHasChanged();
    });

    // ------------------------------------------------------------------ page → engine
    private Task RestartAsync() => _game.SendAsync("restartLevel");

    private Task TogglePauseAsync() => _game.SendAsync("togglePause");

    private Task LeaveAsync() => _game.SendAsync("returnToLobby");

    private Task PlayNextAsync() => _game.SendAsync("playNext");

    private Task ChooseAsync(string levelId) => _game.SendAsync("loadLevel", levelId);

    private Task StepAsync(int step) => _game.SendAsync("stepCourse", step);

    private Task SetPlayerNameAsync(string name)
    {
        _playerName = name;
        return _game.SendAsync("setPlayerName", name);
    }

    private Task BuyColorAsync(string color) => _game.SendAsync("buyCubeColor", color);

    private Task SetSoundAsync(bool enabled) =>
        ChangeAsync(_state.Settings with { SoundEnabled = enabled }, "setSoundEnabled", enabled);

    private Task SetMusicVolumeAsync(int volume) =>
        ChangeAsync(_state.Settings with { MusicVolume = volume }, "setMusicVolume", volume / 100d);

    private Task SetSfxVolumeAsync(int volume) =>
        ChangeAsync(_state.Settings with { SfxVolume = volume }, "setSfxVolume", volume / 100d);

    private Task SetQualityAsync(RenderQuality quality) =>
        ChangeAsync(_state.Settings with { Quality = quality }, "setQuality", quality);

    private Task SetReducedEffectsAsync(bool reduced) =>
        ChangeAsync(_state.Settings with { ReducedEffects = reduced }, "setReducedEffects", reduced);

    private Task ToggleFullscreenAsync() => _game.SendAsync("toggleFullscreen");

    /// <summary>A setting is shown at once: the engine does not repeat it.</summary>
    private Task ChangeAsync(GameSettings settings, string function, object value)
    {
        _state = _state with { Settings = settings };
        return _game.SendAsync(function, value);
    }
}
