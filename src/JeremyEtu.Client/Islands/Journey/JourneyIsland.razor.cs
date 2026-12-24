using JeremyEtu.Client.Interop;
using JeremyEtu.Client.Islands.Journey.Models;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.JSInterop;

namespace JeremyEtu.Client.Islands.Journey;

/// <summary>
/// Horizons: owns the engine and decides which screen is shown. The screens only display what they are given;
/// runs are in JourneyIsland.Runs.cs and the calls coming from the engine in JourneyIsland.Callbacks.cs.
/// </summary>
public sealed partial class JourneyIsland(IJSRuntime js)
{
    // Engine.
    private readonly JourneyEngine _engine = new(js);
    private ElementReference _stage;
    private ElementReference _hudRoot;
    private DotNetObjectReference<JourneyIsland>? _callbacks;
    private bool _disposed;

    // Landscapes.
    private IReadOnlyList<JourneyLevel> _levels = [];
    private bool _sceneReady;
    private bool _loadingScene;
    private Failure? _failure;
    private string? _sceneLevelId;
    private string _levelName = "L’aube des dunes";
    private string _accent = "#ffe1a0";

    // Menus.
    private JourneyScreen _screen;
    private JourneySettings _settings = new();
    private bool _settingsOpen;
    private string? _playerName = "Voyageur";
    private JourneyMode _mode;
    private string _levelId = "";
    private string _chapterId = "";
    private string? _voyageNote;

    // Progression. Null until the engine has started: the menus open with it.
    private JourneyProgress? _progress;
    private CollectionView? _collection;
    private CollectionTab _collectionTab;
    private bool _changing;

    private LaunchState Launch => _starting ? LaunchState.Starting : _loadingScene || !_sceneReady ? LaunchState.Loading : LaunchState.Ready;

    private string ScreenName => this switch
    {
        { Running: true } => "play",
        { _failure: not null } => "error",
        { _progress: null } => "loading",
        _ => _screen.Wire
    };

    protected override Task OnAfterRenderAsync(bool firstRender) => firstRender ? InitializeAsync() : Task.CompletedTask;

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
        _failure = null;
        if (await LoadEngineAsync() is { } error) _failure = new(error, InitializeAsync);
        if (!_disposed) StateHasChanged();
    }

    /// <summary>Opens the menus, or returns the message to show.</summary>
    private async Task<string?> LoadEngineAsync()
    {
        var engine = await _engine.LoadAsync();
        if (engine.Failed) return $"Chargement impossible : {engine.Error}";
        if (!engine.Ok) return null;

        _settings = await _engine.GetSettingsAsync() ?? new();
        // Text size and contrast already apply to the loading screen.
        StateHasChanged();

        _callbacks ??= DotNetObjectReference.Create(this);
        var start = await _engine.InitializeAsync(_stage, _callbacks, _hudRoot);
        if (start.Failed) return $"Chargement impossible : {start.Error}";
        if (start.Value is not { } menus) return null;
        if (menus.Levels.Count == 0) return "Aucun voyage disponible pour le moment.";

        OpenMenus(menus.Levels, menus.Progress);
        await SelectLevelAsync(_levelId);
        return null;
    }

    /// <summary>First launch: the prologue, then chapter I, rather than a choice of modes.</summary>
    private void OpenMenus(IReadOnlyList<JourneyLevel> levels, JourneyProgress progress)
    {
        var firstLaunch = progress.FirstLaunch && !_settings.PremiseSeen;
        _mode = firstLaunch ? JourneyMode.Voyage : _settings.LastMode;
        _screen = firstLaunch ? JourneyScreen.Premise : JourneyScreen.Title;
        _chapterId = progress.Story.Pick(_settings.LastChapter).Id;
        var open = levels.Where(level => progress.Biome(level.Id).Unlocked).ToList();
        _levelId = (open.Find(level => level.Id == _settings.LastLevel) ?? open[0]).Id;
        _levels = levels;
        _progress = progress;
    }

    /// <summary>The landscape of Libre and Zen.</summary>
    private async Task SelectLevelAsync(string levelId)
    {
        if (_loadingScene || Running || _progress?.Biome(levelId).Unlocked != true) return;
        if (levelId == _sceneLevelId || await LoadSceneAsync(levelId, () => SelectLevelAsync(levelId))) _levelId = levelId;
    }

    /// <summary>Shows the landscape of a chapter, even if it is not open yet in Libre, whose choice does not change.</summary>
    private async Task PreviewAsync(string levelId)
    {
        if (_loadingScene || Running || levelId == _sceneLevelId) return;
        await LoadSceneAsync(levelId, () => PreviewAsync(levelId));
    }

    private async Task<bool> LoadSceneAsync(string levelId, Func<Task> retry)
    {
        _loadingScene = true;
        _failure = null;
        StateHasChanged();

        var scene = await _engine.SelectLevelAsync(levelId);
        _loadingScene = false;
        if (scene.Failed) _failure = new($"Voyage indisponible : {scene.Error}", retry);
        if (!scene.Ok) return false;

        var level = _levels.Single(level => level.Id == levelId);
        _sceneLevelId = levelId;
        _levelName = level.Name;
        _accent = level.AccentColor;
        _sceneReady = true;
        return true;
    }

    // ------------------------------------------------------------------ navigation
    private void Show(JourneyScreen screen)
    {
        _settingsOpen = false;
        _screen = screen;
    }

    private void ShowTitle() => Show(JourneyScreen.Title);

    private void ShowModes() => Show(JourneyScreen.Modes);

    private void ShowMissions() => Show(JourneyScreen.Missions);

    private Task ShowCollectionAsync(CollectionTab tab)
    {
        _collectionTab = tab;
        Show(JourneyScreen.Collection);
        return LoadCollectionAsync();
    }

    private void OnMenuKeyDown(KeyboardEventArgs args)
    {
        if (args.Key != "Escape") return;
        if (_settingsOpen) _settingsOpen = false;
        // The results have their own Escape, ignored while a key is still held from the run.
        else if (_screen != JourneyScreen.Results) ShowTitle();
    }

    private void ClearVoyageNote()
    {
        if (_mode != JourneyMode.Voyage) _voyageNote = null;
    }

    private Task SelectChapterAsync(Chapter chapter)
    {
        if (_starting || !chapter.Unlocked) return Task.CompletedTask;
        _chapterId = chapter.Id;
        _voyageNote = null;
        return PreviewAsync(chapter.LevelId);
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
    // Without an answer, what was there stays.
    private async Task LoadCollectionAsync() => _collection = await _engine.GetCollectionAsync() ?? _collection;

    private Task SwapMissionAsync(string missionId) => ChangeAsync(() => _engine.SwapMissionAsync(missionId));

    private Task EquipAsync(Cosmetic item) => item.Equipped ? Task.CompletedTask : ChangeAsync(async () =>
    {
        await _engine.EquipAsync(item.Id);
        await LoadCollectionAsync();
    });

    /// <summary>One change at a time: the next one waits for the answer.</summary>
    private async Task ChangeAsync(Func<Task> change)
    {
        if (_changing) return;
        _changing = true;
        await change();
        _progress = await _engine.GetProgressAsync() ?? _progress;
        _changing = false;
    }

    /// <summary>What went wrong, and how to try again.</summary>
    private sealed record Failure(string Message, Func<Task> Retry);
}
