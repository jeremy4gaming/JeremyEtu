using JeremyEtu.Client.Interop;
using JeremyEtu.Client.Islands.Journey.Models;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace JeremyEtu.Client.Islands.Journey;

/// <summary>
/// Horizons: owns the engine and decides which screen is there. The screens only show what they are given; the runs are in
/// JourneyIsland.Runs.cs and the calls of the engine in JourneyIsland.Callbacks.cs.
/// </summary>
public sealed partial class JourneyIsland(IJSRuntime js, ILogger<JourneyIsland> logger)
{
    // Engine.
    private readonly JourneyEngine _engine = new(js, logger);
    private ElementReference _stage;
    private ElementReference _hudRoot;
    private DotNetObjectReference<JourneyIsland>? _callbacks;
    private bool _disposed;

    // Menus. Without the progression, the engine has not started yet.
    private JourneyScreen _screen;
    private JourneySettings _settings = new();
    private string? _playerName = "Voyageur";
    private JourneyProgress? _progress;
    private CollectionView? _collection;
    private bool _changing;

    /// <summary>What went wrong. The button that starts a run tries again.</summary>
    private string? _error;

    // Where the next run goes.
    private IReadOnlyList<JourneyLevel> _levels = [];
    private JourneyMode _mode;
    private string _levelId = "";
    private string _chapterId = "";

    /// <summary>The landscape behind the menus, or on its way there: the last one asked for wins.</summary>
    private string? _sceneLevelId;
    private Task _scene = Task.CompletedTask;

    private Place? Place => _progress is null ? null
        : _mode == JourneyMode.Voyage ? Place.Of(_progress.Story, _chapterId)
        : Place.Of(_levels, _progress.Biome(_levelId));

    private JourneyLevel? Landscape => _levels.FirstOrDefault(level => level.Id == Place?.LevelId);

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (!firstRender) return;
        await InitializeAsync();
        if (!_disposed) StateHasChanged();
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
        _error = null;
        var engine = await _engine.LoadAsync();
        if (engine.Failed) _error = $"Le jeu n’a pas pu se charger : {engine.Error}";
        if (!engine.Ok) return;

        _settings = await _engine.GetSettingsAsync() ?? new();
        // The size of the text and the contrast are already those of the player while the rest loads.
        StateHasChanged();

        _callbacks ??= DotNetObjectReference.Create(this);
        var start = await _engine.InitializeAsync(_stage, _callbacks, _hudRoot);
        if (start.Failed) _error = $"Le jeu n’a pas pu démarrer : {start.Error}";
        if (start.Value is not { } menus) return;
        OpenMenus(menus);
        await ShowPlaceAsync();
    }

    private void OpenMenus(JourneyStart menus)
    {
        (_levels, _progress) = menus;
        _mode = _progress.FirstLaunch && !_settings.PremiseSeen ? JourneyMode.Voyage : _settings.LastMode;
        _chapterId = _progress.Story.Pick(_settings.LastChapter).Id;
        _levelId = (_levels.FirstOrDefault(level => level.Id == _settings.LastLevel && _progress.Biome(level.Id).Unlocked) ?? _levels[0]).Id;
        StateHasChanged();
    }

    // ------------------------------------------------------------------ choice of a place
    private Task SelectModeAsync(JourneyMode mode)
    {
        _mode = mode;
        return ShowPlaceAsync();
    }

    /// <summary>Goes from place to place, through those that are not open yet too.</summary>
    /// <param name="step">1 for the next one, -1 for the one before.</param>
    private Task StepAsync(int step)
    {
        if (_progress is null) return Task.CompletedTask;
        if (_mode == JourneyMode.Voyage) _chapterId = Around(_progress.Chapters, chapter => chapter.Id == _chapterId, step).Id;
        else _levelId = Around(_levels, level => level.Id == _levelId, step).Id;
        return ShowPlaceAsync();
    }

    private static T Around<T>(IReadOnlyList<T> places, Func<T, bool> isChosen, int step)
    {
        var chosen = places.Index().Single(place => isChosen(place.Item)).Index;
        return places[(chosen + step + places.Count) % places.Count];
    }

    /// <summary>Shows the landscape of the chosen place, or waits for it when it is already on its way.</summary>
    private Task ShowPlaceAsync()
    {
        if (Place is not { LevelId: var levelId } || levelId == _sceneLevelId) return _scene;
        _sceneLevelId = levelId;
        return _scene = LoadSceneAsync(levelId);
    }

    private async Task LoadSceneAsync(string levelId)
    {
        _error = null;
        var scene = await _engine.SelectLevelAsync(levelId);
        // Another one may have been asked for in the meantime.
        if (!scene.Failed || _sceneLevelId != levelId) return;
        _sceneLevelId = null;
        _error = $"Ce paysage n’a pas pu se charger : {scene.Error}";
    }

    // ------------------------------------------------------------------ settings and progression
    private Task ApplySettingsAsync(JourneySettingsPatch patch)
    {
        _settings = _settings.With(patch);
        return _engine.ApplySettingsAsync(patch);
    }

    /// <summary>What is new in it has been seen.</summary>
    private Task OpenNotebookAsync() => ChangeAsync(LoadCollectionAsync);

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
}
