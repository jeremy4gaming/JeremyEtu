using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.JSInterop;
using MudBlazor;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public sealed partial class Immersive
{
    private static readonly ColorShopItem[] DefaultColorShop = [new() { Color = "#22d3ee", Name = "Cyan", Price = 0, Owned = true, Selected = true, Affordable = true }];
    private static readonly LevelCategory[] LevelCategories =
    [
        new("easy", "Facile", 1, 3),
        new("medium", "Moyen", 4, 6),
        new("hard", "Difficile", 7, 10)
    ];

    private readonly HudState _hud = new();
    private readonly List<LevelListItem> _levels = [];
    private readonly List<ScoreState> _scores = [];
    private readonly List<OnlinePlayerState> _onlinePlayers = [];
    private readonly Dictionary<string, int> _levelPresence = [with(StringComparer.OrdinalIgnoreCase)];

    private IJSObjectReference? _module;
    private DotNetObjectReference<Immersive>? _dotNetRef;
    private ProfileState? _profile;
    private bool _sidebarOpen;
    private bool _showStartOverlay = true;
    private bool _isGameOver;
    private bool _isLevelComplete;
    private bool _showCrash;
    private static readonly (string Value, string Label)[] Qualities = [("performance", "Perf."), ("balanced", "Équilibrée"), ("high", "Élevée")];
    private string _selectedLevelId = string.Empty;
    private string _userName = string.Empty;
    private string _playerColor = DefaultColorShop[0].Color;
    private EconomyState _economy = new() { Shop = [.. DefaultColorShop] };
    private bool _soundEnabled = true;
    private int _musicVolume = 62;
    private int _sfxVolume = 82;
    private string _quality = "balanced";
    private bool _reducedEffects;
    private bool _isFullscreen;
    private bool _settingsOpenedFromOverlay;
    private bool _resumeAfterSettings;
    private bool _disposed;
    private string _selectedWorldKey = LevelCategories[0].Key;

    private OnlinePlayerState[] _activeRemotePlayers = [];
    private OnlinePlayerState[] _racePlayers = [];
    private int _localRacePosition;

    private OnlinePlayerState[] ActiveRemotePlayers => _activeRemotePlayers;

    private int ActiveRemotePlayerCount => ActiveRemotePlayers.Length;

    private OnlinePlayerState[] RacePlayers => _racePlayers;

    private int LocalRacePosition => _localRacePosition;

    private void RefreshOnlineViews()
    {
        _activeRemotePlayers = [.. _onlinePlayers
            .Where(player => !player.IsLocal && player.IsAlive && !player.IsPaused && !player.IsLevelComplete)];
        _racePlayers = [.. _onlinePlayers
            .Where(player => player.Mode == "play" && (player.IsAlive || player.IsLevelComplete))
            .OrderByDescending(player => player.Progress)
            .ThenBy(player => player.Attempts)];
        var index = Array.FindIndex(_racePlayers, player => player.IsLocal);
        _localRacePosition = index < 0 ? _racePlayers.Length : index + 1;
    }

    private string ActiveRemotePlayerCountText => ActiveRemotePlayerCount == 1 ? "1 joueur" : $"{ActiveRemotePlayerCount} joueurs";

    private LevelListItem? SelectedLevel => _levels.FirstOrDefault(level => level.Id == _selectedLevelId);

    private string SelectedLevelName => SelectedLevel?.Name ?? (_hud.LevelName == "Chargement" ? "Sélection en cours" : _hud.LevelName);

    private int SelectedLevelDuration => SelectedLevel is null ? 30 : Math.Clamp((int)Math.Round(27 + SelectedLevel.Difficulty * 3.3), 30, 60);

    private string SelectedLevelDifficultyLabel => SelectedLevel is null ? "Chargement" : SelectedLevel.Difficulty switch
    {
        <= 3 => "Facile",
        <= 6 => "Moyen",
        _ => "Difficile"
    };

    private static string GetPlayerColorClass(ColorShopItem item) => $"{(item.Selected ? "selected" : string.Empty)} {(item.Owned ? "owned" : string.Empty)} {(!item.Owned && !item.Affordable ? "locked" : string.Empty)}";

    private static string GetColorShopPriceLabel(ColorShopItem item) => item.Owned ? "OK" : $"{item.Price} pièces";

    private static string GetColorShopTitle(ColorShopItem item) => item.Owned ? $"Utiliser {item.Name}" : $"Acheter {item.Name} pour {item.Price} grosses pièces";

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (!firstRender || _disposed)
        {
            return;
        }

        try
        {
            var module = await JSRuntime.InvokeAsync<IJSObjectReference>("import", "./dist/immersive.js");
            if (_disposed)
            {
                await module.DisposeAsync();
                return;
            }

            _module = module;
            _dotNetRef = DotNetObjectReference.Create(this);
            await module.InvokeVoidAsync("initializeImmersiveGame", _dotNetRef);
            if (_disposed || !ReferenceEquals(_module, module))
            {
                return;
            }

            var settings = JsonSerializer.Deserialize(await module.InvokeAsync<JsonElement>("getGameSettings"),
                GameJsonContext.Default.GameSettingsState) ?? new GameSettingsState();
            _soundEnabled = settings.SoundEnabled;
            _musicVolume = settings.MusicVolume;
            _sfxVolume = settings.SfxVolume;
            _quality = settings.Quality;
            _reducedEffects = settings.ReducedEffects;
            _isFullscreen = settings.IsFullscreen;
            await module.InvokeVoidAsync("setPlayerColor", _playerColor);
            if (!_disposed)
            {
                await InvokeAsync(StateHasChanged);
            }
        }
        catch (JSDisconnectedException) when (_disposed)
        {
        }
        catch (JSException) when (_disposed)
        {
        }
        catch (ObjectDisposedException) when (_disposed)
        {
        }
    }

    [JSInvokable]
    public async Task OnGameStateChanged(string payload)
    {
        if (_disposed)
        {
            return;
        }

        var state = JsonSerializer.Deserialize(payload, GameJsonContext.Default.GameState);
        if (state is null)
        {
            return;
        }

        _hud.LevelName = state.Hud.LevelName;
        _hud.Progress = state.Hud.Progress;
        _hud.Attempts = state.Hud.Attempts;
        _hud.IsPaused = state.Hud.IsPaused;
        _hud.Message = state.Hud.Message;
        _isGameOver = state.Hud.IsGameOver;
        _isLevelComplete = state.Hud.IsLevelComplete;
        // A crash is a one-tap retry, never a trip through the menu; only a finished level returns to it.
        _showCrash = _isGameOver && !_isLevelComplete && !_showStartOverlay;
        if (_isLevelComplete)
        {
            _showStartOverlay = true;
            _sidebarOpen = false;
        }

        _levels.Clear();
        _levels.AddRange(state.Levels);
        if (string.IsNullOrWhiteSpace(_selectedLevelId) && _levels.Count > 0)
        {
            _selectedLevelId = _levels[0].Id;
            SyncSelectedWorld(_selectedLevelId);
        }
        else if (_levels.Any(level => level.Id == state.Hud.LevelId))
        {
            _selectedLevelId = state.Hud.LevelId;
            SyncSelectedWorld(_selectedLevelId);
        }

        _scores.Clear();
        _scores.AddRange(state.Leaderboard);
        _onlinePlayers.Clear();
        _onlinePlayers.AddRange(state.OnlinePlayers);
        RefreshOnlineViews();
        _levelPresence.Clear();
        foreach (var presence in state.LevelPresence)
        {
            _levelPresence[presence.Key] = Math.Max(0, presence.Value);
        }
        _profile = state.Profile;
        _economy = state.Economy ?? new EconomyState { Shop = [.. DefaultColorShop] };
        _playerColor = _economy.Shop.FirstOrDefault(item => item.Selected)?.Color ?? _playerColor;
        if (!string.IsNullOrWhiteSpace(_profile?.DisplayName) && string.IsNullOrWhiteSpace(_userName))
        {
            _userName = _profile.DisplayName;
        }

        if (!_disposed)
        {
            await InvokeAsync(StateHasChanged);
        }
    }

    [JSInvokable]
    public Task OnGameStartedByInput()
    {
        if (_disposed)
        {
            return Task.CompletedTask;
        }

        _isGameOver = false;
        _isLevelComplete = false;
        _showCrash = false;
        _showStartOverlay = false;
        _sidebarOpen = false;
        return InvokeAsync(StateHasChanged);
    }

    private async Task RestartLevelAsync()
    {
        if (_module is not null)
        {
            await _module.InvokeVoidAsync("restartLevel");
        }
    }

    private async Task TogglePauseAsync()
    {
        if (_module is not null)
        {
            await _module.InvokeVoidAsync("togglePause");
        }
    }

    private async Task ShowMenu()
    {
        _showCrash = false;
        _showStartOverlay = true;
        _sidebarOpen = false;
        if (_module is not null)
        {
            await _module.InvokeVoidAsync("returnToLobby");
        }
    }

    private async Task StartGameAsync()
    {
        _isGameOver = false;
        _isLevelComplete = false;
        _showCrash = false;
        _showStartOverlay = false;
        _sidebarOpen = false;
        if (_module is not null)
        {
            await _module.InvokeVoidAsync("restartLevel");
        }
    }

    private async Task ShowOptions()
    {
        _settingsOpenedFromOverlay = true;
        _resumeAfterSettings = false;
        _showStartOverlay = false;
        _sidebarOpen = true;
        if (_module is not null && !_hud.IsPaused)
        {
            await _module.InvokeVoidAsync("togglePause");
        }
    }

    private async Task LoadLevelAsync(string levelId)
    {
        _selectedLevelId = levelId;
        if (_module is not null && !string.IsNullOrWhiteSpace(levelId))
        {
            await _module.InvokeVoidAsync("loadLevel", levelId);
        }
    }

    private string GetStartLevelChoiceClass(string levelId) => _selectedLevelId == levelId ? "selected" : string.Empty;

    private LevelCategory SelectedWorld => LevelCategories.FirstOrDefault(category => category.Key == _selectedWorldKey) ?? LevelCategories[0];

    private bool IsWorldSelected(LevelCategory category) => string.Equals(_selectedWorldKey, category.Key, StringComparison.OrdinalIgnoreCase);

    private string GetWorldChoiceClass(LevelCategory category) => $"world-{category.Key} {(IsWorldSelected(category) ? "selected" : string.Empty)}";

    private int GetWorldPlayerCount(LevelCategory category) => GetLevelsForCategory(category).Sum(level => GetLevelPlayerCount(level.Id));

    private string GetWorldPlayerCountText(LevelCategory category)
    {
        var count = GetWorldPlayerCount(category);
        return count == 1 ? "1 joueur" : $"{count} joueurs";
    }

    private void SelectWorld(string worldKey)
    {
        if (LevelCategories.Any(category => category.Key == worldKey))
        {
            _selectedWorldKey = worldKey;
        }
    }

    private void SyncSelectedWorld(string levelId)
    {
        var level = _levels.FirstOrDefault(level => level.Id == levelId);
        if (level is null)
        {
            return;
        }

        var category = LevelCategories.FirstOrDefault(category => level.Difficulty >= category.MinDifficulty && level.Difficulty <= category.MaxDifficulty);
        if (category is not null)
        {
            _selectedWorldKey = category.Key;
        }
    }

    private IEnumerable<LevelListItem> GetLevelsForCategory(LevelCategory category) => _levels
        .Where(level => level.Difficulty >= category.MinDifficulty && level.Difficulty <= category.MaxDifficulty)
        .OrderBy(level => level.Difficulty)
        .ThenBy(level => level.Name, StringComparer.CurrentCulture);

    private int GetLevelPlayerCount(string levelId) => _levelPresence.TryGetValue(levelId, out var count) ? count : 0;

    private string GetLevelPlayerCountText(string levelId)
    {
        var count = GetLevelPlayerCount(levelId);
        return count == 1 ? "1 joueur en ligne" : $"{count} joueurs en ligne";
    }

    private string GetLevelChoiceLabel(LevelListItem level) => $"{level.Name}, {GetLevelPlayerCountText(level.Id)}";

    private async Task OnPlayerNameChanged(string value)
    {
        _userName = value;

        if (_module is not null)
        {
            await _module.InvokeVoidAsync("setPlayerName", _userName);
        }
    }

    private async Task OnPlayerColorChanged(string color)
    {
        if (_module is not null)
        {
            await _module.InvokeAsync<bool>("buyCubeColor", color);
        }
    }

    private async Task OnSoundEnabledChanged(ChangeEventArgs args)
    {
        _soundEnabled = args.Value is bool value && value;
        if (_module is not null)
        {
            await _module.InvokeVoidAsync("setSoundEnabled", _soundEnabled);
        }
    }

    private async Task OnMusicVolumeChanged(ChangeEventArgs args)
    {
        if (int.TryParse(args.Value?.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var volume))
        {
            _musicVolume = Math.Clamp(volume, 0, 100);
        }

        if (_module is not null)
        {
            await _module.InvokeVoidAsync("setMusicVolume", _musicVolume / 100d);
        }
    }

    private async Task OnSfxVolumeChanged(ChangeEventArgs args)
    {
        if (int.TryParse(args.Value?.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var volume))
        {
            _sfxVolume = Math.Clamp(volume, 0, 100);
        }

        if (_module is not null)
        {
            await _module.InvokeVoidAsync("setSfxVolume", _sfxVolume / 100d);
        }
    }

    private async Task OnQualityChanged(ChangeEventArgs args)
    {
        _quality = args.Value?.ToString() ?? "balanced";
        if (_module is not null)
        {
            await _module.InvokeVoidAsync("setQuality", _quality);
        }
    }

    private async Task OnReducedEffectsChanged(ChangeEventArgs args)
    {
        _reducedEffects = args.Value is bool value && value;
        if (_module is not null)
        {
            await _module.InvokeVoidAsync("setReducedEffects", _reducedEffects);
        }
    }

    private async Task ToggleFullscreenAsync()
    {
        if (_module is not null)
        {
            _isFullscreen = await _module.InvokeAsync<bool>("toggleFullscreen");
        }
    }

    [JSInvokable]
    public Task OnFullscreenChanged(bool isFullscreen)
    {
        if (_disposed)
        {
            return Task.CompletedTask;
        }

        _isFullscreen = isFullscreen;
        return InvokeAsync(StateHasChanged);
    }

    private async Task ToggleSidebarAsync()
    {
        if (!_sidebarOpen)
        {
            _settingsOpenedFromOverlay = false;
            _resumeAfterSettings = !_hud.IsPaused;
            _sidebarOpen = true;
            if (_module is not null && _resumeAfterSettings)
            {
                await _module.InvokeVoidAsync("togglePause");
            }
            return;
        }

        _sidebarOpen = false;
        if (_settingsOpenedFromOverlay)
        {
            _showStartOverlay = true;
            _settingsOpenedFromOverlay = false;
        }
        else if (_module is not null && _resumeAfterSettings && _hud.IsPaused)
        {
            await _module.InvokeVoidAsync("togglePause");
        }
        _resumeAfterSettings = false;
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        var module = _module;
        _module = null;

        if (module is not null)
        {
            try
            {
                await module.InvokeVoidAsync("disposeImmersiveGame");
            }
            catch (JSDisconnectedException)
            {
            }
            catch (JSException)
            {
            }

            try
            {
                await module.DisposeAsync();
            }
            catch (JSDisconnectedException)
            {
            }
            catch (JSException)
            {
            }
        }

        _dotNetRef?.Dispose();
        _dotNetRef = null;
    }
}
