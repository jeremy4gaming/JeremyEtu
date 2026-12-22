using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.JSInterop;
using MudBlazorWebAppJeremyEtu.Client.Interop;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;
using static MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.JourneyText;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

/// <summary>
/// Horizons: owns the engine and decides which screen is shown. The screens only display what they are given;
/// runs are in Journey.Runs.cs and the calls coming from the engine in Journey.Callbacks.cs.
/// </summary>
public sealed partial class Journey(IJSRuntime js)
{
    // Engine.
    private readonly JourneyEngine _engine = new(js);
    private ElementReference _stage;
    private ElementReference _hudRoot;
    private DotNetObjectReference<Journey>? _callbacks;
    private bool _disposed;

    // Loading.
    private List<JourneyLevel> _levels = [];
    private bool _sceneReady;
    private bool _loadingScene;
    private string? _loadError;
    private string? _retryLevelId;
    private string? _sceneLevelId;
    private string _levelName = "L'aube des dunes";
    private string _accent = "#ffe1a0";

    // Menus.
    private JourneyScreen _screen;
    private JourneySettings _settings = new();
    private bool _settingsOpen;
    private string? _playerName = "Voyageur";
    private JourneyMode _mode;
    private string _levelId = "aube-des-dunes";
    private string _chapterId = JourneyStory.Default.First.Id;
    private int _best;
    private string? _voyageNote;

    // Progression.
    private MetaView? _meta;
    private bool _metaBusy;
    private CollectionData? _collection;
    private bool _collectionLoading;
    private CollectionTab _collectionTab;

    private JourneyStory Story => _meta?.Story ?? JourneyStory.Default;

    private MetaChapter Chapter => Story.Find(_chapterId) ?? Story.First;

    private LaunchState Launch => _starting ? LaunchState.Starting : _loadingScene || !_sceneReady ? LaunchState.Loading : LaunchState.Ready;

    private string ScreenName => this switch
    {
        { Running: true } => "play",
        { _loadError: not null } => "error",
        { _levels.Count: 0 } => "loading",
        _ => _screen.Wire
    };

    private string? RecordText
    {
        get
        {
            var biome = _meta?.Biome(_levelId);
            var distance = Math.Max(_best, biome?.Best ?? 0);
            return biome?.Record is { Score: > 0 } record
                ? $"Record ici : {Format(record.Score)} pts · {Format(Math.Max(distance, record.Distance))} m{(record.Medal > 0 ? $" · {record.MedalName}" : "")}"
                : distance > 0 ? $"Record ici : {Format(distance)} m" : null;
        }
    }

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (firstRender) await InitializeAsync();
        else await FocusSceneAfterPauseAsync();
    }

    public async ValueTask DisposeAsync()
    {
        _disposed = true;
        await _engine.DisposeAsync();
        _callbacks?.Dispose();
    }

    // ------------------------------------------------------------------ loading
    private async Task InitializeAsync()
    {
        _sceneReady = false;
        _loadError = null;
        _loadError = await LoadEngineAsync();
        if (!_disposed) StateHasChanged();
    }

    /// <summary>Returns the message to show, or null when the menus can open.</summary>
    private async Task<string?> LoadEngineAsync()
    {
        var engine = await _engine.LoadAsync();
        if (engine.Failed) return $"Chargement impossible : {engine.Error}";
        if (!engine.Ok) return null;

        _settings = await _engine.GetSettingsAsync() ?? new();
        _mode = _settings.LastMode;
        // Text size and contrast already apply to the loading screen.
        StateHasChanged();

        _callbacks ??= DotNetObjectReference.Create(this);
        var levels = await _engine.InitializeAsync(_stage, _callbacks, _hudRoot);
        if (levels.Failed) return $"Chargement impossible : {levels.Error}";
        if (!levels.Ok) return null;
        if (levels.Value is not { Count: > 0 } available) return "Aucun voyage disponible pour le moment.";

        await RefreshMetaAsync();
        _chapterId = Story.Pick(_settings.LastChapter).Id;
        // First launch: the prologue, then chapter I, rather than a choice of modes.
        var firstLaunch = _meta is { FirstLaunch: true } && !_settings.PremiseSeen;
        if (firstLaunch)
        {
            _mode = JourneyMode.Voyage;
            _chapterId = Story.First.Id;
        }
        _screen = firstLaunch ? JourneyScreen.Premise : JourneyScreen.Title;
        _levels = available;
        await SelectLevelAsync(StartingLevel().Id);
        return _loadError;
    }

    private JourneyLevel StartingLevel() =>
        _levels.FirstOrDefault(level => level.Id == _settings.LastLevel && IsUnlocked(level.Id))
        ?? _levels.FirstOrDefault(level => IsUnlocked(level.Id))
        ?? _levels[0];

    private bool IsUnlocked(string levelId) => _meta?.IsUnlocked(levelId) ?? true;

    private async Task SelectLevelAsync(string levelId)
    {
        if (_loadingScene || Running || !IsUnlocked(levelId)) return;
        if (_sceneReady && levelId == _levelId && _sceneLevelId == levelId) return;
        if (!await LoadSceneAsync(levelId)) return;
        if (_levelId != levelId) _best = 0;
        _levelId = levelId;
    }

    /// <summary>Shows a landscape behind the menus. A chapter preview uses it without changing the Libre choice.</summary>
    private async Task<bool> LoadSceneAsync(string levelId)
    {
        if (_levels.FirstOrDefault(level => level.Id == levelId) is not { } level) return false;
        _loadingScene = true;
        _loadError = null;
        _retryLevelId = levelId;
        StateHasChanged();

        var scene = await _engine.SelectLevelAsync(levelId);
        _loadingScene = false;
        if (scene.Failed) _loadError = $"Voyage indisponible : {scene.Error}";
        if (!scene.Ok) return false;

        _retryLevelId = null;
        _sceneLevelId = levelId;
        _levelName = level.Name;
        _accent = level.AccentColor;
        _sceneReady = true;
        return true;
    }

    private Task RetryAsync()
    {
        if (_loadingScene) return Task.CompletedTask;
        if (_retryLevelId is not { } levelId || _levels.Count == 0) return InitializeAsync();
        // A chapter preview may be a landscape that Libre has not opened yet.
        return _mode == JourneyMode.Voyage && !IsUnlocked(levelId) ? LoadSceneAsync(levelId) : SelectLevelAsync(levelId);
    }

    // ------------------------------------------------------------------ navigation
    private void Show(JourneyScreen screen)
    {
        if (Running) return;
        _settingsOpen = false;
        _screen = screen;
    }

    private void ShowTitle() => Show(JourneyScreen.Title);

    private void ShowModes() => Show(JourneyScreen.Modes);

    private Task ShowMissionsAsync()
    {
        Show(JourneyScreen.Missions);
        return RefreshMetaAsync();
    }

    private Task ShowCollectionAsync(CollectionTab tab)
    {
        _collectionTab = tab;
        Show(JourneyScreen.Collection);
        return LoadCollectionAsync();
    }

    private Task OnMenuKeyDownAsync(KeyboardEventArgs args)
    {
        if (args.Key != "Escape" || Running) return Task.CompletedTask;
        if (_settingsOpen) _settingsOpen = false;
        else if (_screen == JourneyScreen.Ending) return LeaveEndingAsync(JourneyScreen.Title);
        // The results have their own Escape, ignored while a key is still held from the run.
        else if (_screen != JourneyScreen.Results) ShowTitle();
        return Task.CompletedTask;
    }

    private void ClearVoyageNote()
    {
        if (_mode != JourneyMode.Voyage) _voyageNote = null;
    }

    private Task SelectChapterAsync(MetaChapter chapter)
    {
        if (Running || _starting || !Story.IsUnlocked(chapter)) return Task.CompletedTask;
        _chapterId = chapter.Id;
        _voyageNote = null;
        return chapter.LevelId is { } levelId && levelId != _sceneLevelId && !_loadingScene ? LoadSceneAsync(levelId) : Task.CompletedTask;
    }

    // ------------------------------------------------------------------ settings
    private void ToggleSettings() => _settingsOpen = !_settingsOpen;

    private Task ToggleSoundAsync() => ApplySettingsAsync(new() { Sound = !_settings.Sound });

    private Task ApplySettingsAsync(JourneySettingsPatch patch)
    {
        _settings = _settings.With(patch);
        return _engine.ApplySettingsAsync(patch);
    }

    private Task SetArtSettingAsync((string Name, double Value) setting) => _engine.SetArtSettingAsync(setting.Name, setting.Value);

    // ------------------------------------------------------------------ progression
    // An unexpected answer keeps the previous view.
    private async Task RefreshMetaAsync() => _meta = await _engine.GetMetaAsync() ?? _meta;

    private async Task LoadCollectionAsync()
    {
        _collectionLoading = true;
        var collection = await _engine.GetCollectionAsync();
        if (collection is { Cosmetics.Count: > 0 } or { Achievements.Count: > 0 }) _collection = collection;
        _collectionLoading = false;
    }

    private Task SwapMissionAsync(string missionId) => ChangeMetaAsync(() => _engine.SwapMissionAsync(missionId));

    private Task EquipAsync(CosmeticItem item) => item is { Owned: true, Equipped: false }
        ? ChangeMetaAsync(async () =>
        {
            await _engine.EquipAsync(item);
            await LoadCollectionAsync();
        })
        : Task.CompletedTask;

    private async Task ChangeMetaAsync(Func<Task> change)
    {
        if (_metaBusy || Running) return;
        _metaBusy = true;
        await change();
        await RefreshMetaAsync();
        _metaBusy = false;
    }
}
