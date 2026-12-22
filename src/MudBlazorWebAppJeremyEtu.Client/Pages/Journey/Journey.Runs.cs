using MudBlazorWebAppJeremyEtu.Client.Interop;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public sealed partial class Journey
{
    private JourneyRun? _run;
    private bool _starting;
    private bool _paused;
    private bool _wasPaused;

    // Photo mode hides the pause dialog; the run stays paused.
    private bool _photo;
    private bool _leftPhoto;

    private bool Running => _run is { Finished: false };

    private bool CanStart => Launch == LaunchState.Ready && _loadError is null && !Running;

    private string PlayerName => _playerName?.Trim() ?? "";

    // ------------------------------------------------------------------ start
    private Task StartAsync() => StartRunAsync(null);

    private Task ReplayAsync(long seed) => StartRunAsync(seed);

    private Task StartFromTitleAsync() => _mode == JourneyMode.Voyage ? StartVoyageAsync(Story.Next?.Id ?? _chapterId) : StartAsync();

    private async Task StartRunAsync(long? seed)
    {
        if (_mode == JourneyMode.Voyage)
        {
            await StartVoyageAsync(_chapterId);
            return;
        }
        if (!CanStart) return;
        if (!IsUnlocked(_levelId))
        {
            ShowModes();
            return;
        }
        // After a Voyage or a chapter preview the scene holds another landscape.
        await SelectLevelAsync(_levelId);
        if (_sceneLevelId != _levelId || !CanStart) return;

        _starting = true;
        await _engine.SetModeAsync(_mode);
        var start = await _engine.StartAsync(PlayerName, seed);
        _starting = false;
        if (start.Failed) _loadError = $"Démarrage impossible : {start.Error}";
        if (!start.Value) return;

        await BeginRunAsync(new(_mode));
        if (_settings.LastMode != _mode || _settings.LastLevel != _levelId)
            await ApplySettingsAsync(new() { LastMode = _mode, LastLevel = _levelId });
    }

    /// <summary>A Voyage that cannot start leaves a note in the menus: Libre and Zen keep working.</summary>
    private async Task StartVoyageAsync(string chapterId)
    {
        if (!CanStart) return;
        var chapter = Story.Find(chapterId) ?? Story.Next ?? Story.First;
        _mode = JourneyMode.Voyage;
        if (!Story.IsUnlocked(chapter))
        {
            ShowModes();
            return;
        }
        _chapterId = chapter.Id;
        if (chapter.Id == Story.First.Id && !_settings.PremiseSeen)
        {
            Show(JourneyScreen.Premise);
            return;
        }

        _starting = true;
        _voyageNote = null;
        await _engine.SetModeAsync(JourneyMode.Voyage);
        var start = await _engine.StartVoyageAsync(chapter.Id, PlayerName);
        _starting = false;
        if (!start.Value)
        {
            _voyageNote = start.Status switch
            {
                ScriptStatus.Missing => "Le Voyage n'est pas encore disponible ici. Libre et Zen vous attendent.",
                ScriptStatus.Failed => $"Le voyage n'a pas pu partir : {start.Error}",
                _ => "Le voyage n'a pas pu partir. Réessayez dans un instant."
            };
            await _engine.SetModeAsync(JourneyMode.Libre);
            // The prologue has no room for the note: the list of chapters shows it.
            if (_screen == JourneyScreen.Premise) ShowModes();
            return;
        }

        // The engine prepared its own scene: the landscapes of this chapter and of the next ones.
        _sceneLevelId = null;
        await BeginRunAsync(new(JourneyMode.Voyage, chapter));
        if (_settings.LastMode != JourneyMode.Voyage || _settings.LastChapter != chapter.Id)
            await ApplySettingsAsync(new() { LastMode = JourneyMode.Voyage, LastChapter = chapter.Id });
    }

    private async Task StartFromPremiseAsync()
    {
        if (_starting) return;
        if (!_settings.PremiseSeen) await ApplySettingsAsync(new() { PremiseSeen = true });
        await StartVoyageAsync(Story.First.Id);
    }

    private Task BeginRunAsync(JourneyRun run)
    {
        _run = run;
        _settingsOpen = false;
        ResumePlay();
        // Off the start button, about to be removed: Space must reach the scene to jump.
        return _stage.TryFocusAsync();
    }

    // ------------------------------------------------------------------ pause
    private void ResumePlay()
    {
        _paused = false;
        _photo = false;
        _leftPhoto = false;
    }

    private async Task TogglePauseAsync()
    {
        if (_photo || !Running) return;
        SetPauseState(await _engine.TogglePauseAsync() ?? _paused);
    }

    private void SetPauseState(bool paused)
    {
        if (paused)
        {
            _paused = true;
            return;
        }
        _settingsOpen = false;
        ResumePlay();
    }

    // The scene, not the pause button: a focused button would swallow Space.
    private Task FocusSceneAfterPauseAsync()
    {
        var resumed = _wasPaused && !_paused && Running;
        _wasPaused = _paused;
        return resumed ? _stage.TryFocusAsync() : Task.CompletedTask;
    }

    private async Task EnterPhotoAsync()
    {
        if (_photo || !_paused || !Running) return;
        if (await _engine.EnterPhotoAsync()) SetPhotoState(true);
    }

    private void SetPhotoState(bool active)
    {
        if (_photo == active) return;
        _photo = active && Running && _paused;
        if (_photo) _settingsOpen = false;
        _leftPhoto = !active;
    }

    // ------------------------------------------------------------------ end
    private async Task EndRunAsync()
    {
        if (_run is not { Finished: false } run) return;
        await _engine.EndRunAsync();
        // The summary sent by the engine usually ends the run first; without it the pause values stay.
        if (!run.Finished) Finish(run);
    }

    private void Finish(JourneyRun run)
    {
        run.Finish();
        ResumePlay();
        Show(run.Arrived ? JourneyScreen.Ending : JourneyScreen.Results);
    }

    private async Task RefreshAfterRunAsync(JourneyRun run)
    {
        await RefreshMetaAsync();
        if (run.Mode == JourneyMode.Voyage) _chapterId = run.Report?.NextChapter ?? Story.Next?.Id ?? _chapterId;
        // Gives the rewards their names.
        if (run.Report is { Unlocks.Count: > 0 } or { Achievements.Count: > 0 }) await LoadCollectionAsync();
    }

    private async Task LeaveEndingAsync(JourneyScreen next)
    {
        if (Story.EpilogueAfter(_run?.Report) is not null) await _engine.MarkEpilogueSeenAsync();
        _mode = JourneyMode.Voyage;
        Show(next);
    }
}
