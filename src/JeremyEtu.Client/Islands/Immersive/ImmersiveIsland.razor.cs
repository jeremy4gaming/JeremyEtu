using System.Text.Json;
using JeremyEtu.Client.Interop;
using JeremyEtu.Client.Islands.Immersive.Models;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace JeremyEtu.Client.Islands.Immersive;

/// <summary>Immersive: the engine runs the race, this page shows its state and forwards the player's choices.</summary>
public sealed partial class ImmersiveIsland(IJSRuntime js)
{
    private readonly ScriptModule _game = new(js, "./dist/immersive.js", "initializeImmersiveGame", "disposeImmersiveGame");
    private DotNetObjectReference<ImmersiveIsland>? _callbacks;
    private bool _disposed;
    private string? _loadError;

    // What the engine last sent. Nothing yet: the menu only shows the courses.
    private bool _ready;
    private GameState _state = new();
    private LiveRace _race = new([]);
    private GameSettings _settings = new();

    // What the player chose.
    private LevelWorld _world = LevelWorld.All[0];
    private string _levelId = "";
    private string? _playerName;
    private string _color = Economy.DefaultColor;

    // What is on screen.
    private bool _menuOpen = true;
    private bool _levelComplete;
    private bool _crashed;
    private bool _optionsOpen;
    private bool _optionsFromMenu;
    private bool _resumeAfterOptions;

    // The button is explained once for each vehicle, during the try in which it first comes.
    private readonly HashSet<Vehicle> _explained = [];
    private (Vehicle Vehicle, int Attempt) _tip;

    /// <summary>The courses, known by the server: the menu shows them without waiting for the engine.</summary>
    [Parameter, EditorRequired]
    public IReadOnlyList<GameLevel> Levels { get; set; } = [];

    private HudState Hud => _state.Hud;

    private Economy Economy => _state.Economy ?? Economy.Default;

    protected override void OnInitialized()
    {
        _state = new() { Levels = Levels };
        FollowLevel(_state);
    }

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
            if (start.Ok) await ReadSettingsAsync();
            else _loadError = start.Failed ? start.Error : null;
        }
        else if (game.Failed)
        {
            _loadError = game.Error;
        }
    }

    private async Task ReadSettingsAsync()
    {
        var stored = await _game.CallAsync<JsonElement>("getGameSettings");
        if (stored.Value.ValueKind == JsonValueKind.Object)
            _settings = stored.Value.Deserialize(ImmersiveJsonContext.Default.GameSettings) ?? _settings;
    }

    // ------------------------------------------------------------------ engine → page
    [JSInvokable]
    public Task OnGameStateChanged(string payload) =>
        !_disposed && JsonSerializer.Deserialize(payload, ImmersiveJsonContext.Default.GameState) is { } state
            ? UpdateAsync(() => Receive(state))
            : Task.CompletedTask;

    /// <summary>The player started with Space or by touching the scene.</summary>
    [JSInvokable]
    public Task OnGameStartedByInput() => UpdateAsync(EnterRace);

    [JSInvokable]
    public Task OnFullscreenChanged(bool isFullscreen) => UpdateAsync(() => _settings = _settings with { IsFullscreen = isFullscreen });

    private Task UpdateAsync(Action update) => _disposed ? Task.CompletedTask : InvokeAsync(() =>
    {
        update();
        StateHasChanged();
    });

    private void Receive(GameState state)
    {
        _ready = true;
        _state = state;
        _race = new(state.OnlinePlayers, state.Robots);
        _color = Economy.Shop.FirstOrDefault(item => item.Selected)?.Color ?? _color;
        // The engine only knows the name of the last visit: after that, the player is typing it here.
        _playerName ??= state.PlayerName;
        FollowLevel(state);
        // Play was pressed on a course that then failed to download: back to the menu, which says so.
        if (state.Notice == "course") _menuOpen = true;

        _levelComplete = Hud.IsLevelComplete;
        if (_levelComplete)
        {
            _menuOpen = true;
            _optionsOpen = false;
        }
        // A crash is a one-tap retry, never a trip through the menu; only a finished level returns to it.
        _crashed = Hud.IsGameOver && !_levelComplete && !_menuOpen;
        if (!_menuOpen && _explained.Add(Hud.Vehicle)) _tip = (Hud.Vehicle, Hud.Attempts);
    }

    // The tab only follows when the level changes: a state received while the player browses must not move it.
    private void FollowLevel(GameState state)
    {
        var level = state.Levels.FirstOrDefault(level => level.Id == state.Hud.LevelId)
            ?? (_levelId.Length == 0 && state.Levels.Count > 0 ? state.Levels[0] : null);
        if (level is null || level.Id == _levelId) return;
        _levelId = level.Id;
        ShowSelectedWorld();
    }

    private void ShowSelectedWorld() => _world = LevelWorld.Of(_state.Levels.FirstOrDefault(level => level.Id == _levelId)) ?? _world;

    // ------------------------------------------------------------------ race
    private void EnterRace()
    {
        _levelComplete = false;
        _crashed = false;
        _menuOpen = false;
        _optionsOpen = false;
        ShowSelectedWorld();
    }

    private Task StartAsync()
    {
        EnterRace();
        return RestartAsync();
    }

    private Task RestartAsync() => _game.SendAsync("restartLevel");

    private Task TogglePauseAsync() => _game.SendAsync("togglePause");

    private Task ReturnToMenuAsync()
    {
        _crashed = false;
        _menuOpen = true;
        _optionsOpen = false;
        return _game.SendAsync("returnToLobby");
    }

    private Task SelectLevelAsync(string levelId)
    {
        _levelId = levelId;
        return _game.SendAsync("loadLevel", levelId);
    }

    // ------------------------------------------------------------------ options
    private void OpenOptionsFromMenu()
    {
        _optionsFromMenu = true;
        _resumeAfterOptions = false;
        _menuOpen = false;
        _optionsOpen = true;
    }

    private Task ToggleOptionsAsync()
    {
        if (!_optionsOpen)
        {
            _optionsOpen = true;
            _resumeAfterOptions = !Hud.IsPaused;
            return _resumeAfterOptions ? TogglePauseAsync() : Task.CompletedTask;
        }

        var resume = _resumeAfterOptions && Hud.IsPaused && !_optionsFromMenu;
        _menuOpen |= _optionsFromMenu;
        _optionsOpen = false;
        _optionsFromMenu = false;
        _resumeAfterOptions = false;
        return resume ? TogglePauseAsync() : Task.CompletedTask;
    }

    private Task SetPlayerNameAsync(string name)
    {
        _playerName = name;
        return _game.SendAsync("setPlayerName", name);
    }

    private Task BuyColorAsync(string color) => _game.SendAsync("buyCubeColor", color);

    private Task SetSoundAsync(bool enabled)
    {
        _settings = _settings with { SoundEnabled = enabled };
        return _game.SendAsync("setSoundEnabled", enabled);
    }

    private Task SetMusicVolumeAsync(int volume)
    {
        _settings = _settings with { MusicVolume = volume };
        return _game.SendAsync("setMusicVolume", volume / 100d);
    }

    private Task SetSfxVolumeAsync(int volume)
    {
        _settings = _settings with { SfxVolume = volume };
        return _game.SendAsync("setSfxVolume", volume / 100d);
    }

    private Task SetQualityAsync(RenderQuality quality)
    {
        _settings = _settings with { Quality = quality };
        return _game.SendAsync("setQuality", quality);
    }

    private Task SetReducedEffectsAsync(bool reduced)
    {
        _settings = _settings with { ReducedEffects = reduced };
        return _game.SendAsync("setReducedEffects", reduced);
    }

    private async Task ToggleFullscreenAsync()
    {
        var fullscreen = await _game.CallAsync<bool>("toggleFullscreen");
        if (fullscreen.Ok) _settings = _settings with { IsFullscreen = fullscreen.Value };
    }
}
