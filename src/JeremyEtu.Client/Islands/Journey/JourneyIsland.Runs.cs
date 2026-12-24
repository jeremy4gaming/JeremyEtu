using System.Diagnostics.CodeAnalysis;
using JeremyEtu.Client.Interop;
using JeremyEtu.Client.Islands.Journey.Models;

namespace JeremyEtu.Client.Islands.Journey;

public sealed partial class JourneyIsland
{
    private JourneyRun? _run;
    private bool _starting;
    private bool _paused;

    // Photo mode hides the pause dialog; the run stays paused.
    private bool _photo;
    private bool _leftPhoto;

    private bool Running => _run is { Finished: false };

    [MemberNotNullWhen(true, nameof(_progress))]
    private bool CanStart => _progress is not null && _failure is null && Launch == LaunchState.Ready && !Running;

    private string PlayerName => _playerName?.Trim() ?? "";

    // ------------------------------------------------------------------ start
    private Task StartAsync() => StartRunAsync(null);

    private Task ReplayAsync(uint seed) => StartRunAsync(seed);

    private Task StartFromTitleAsync() => _mode == JourneyMode.Voyage ? StartVoyageAsync(_progress?.Story.Next?.Id ?? _chapterId) : StartAsync();

    /// <summary>Libre or Zen, in the chosen landscape.</summary>
    private async Task StartRunAsync(uint? seed)
    {
        if (!CanStart) return;
        // After a Voyage, or the preview of a chapter, the scene holds another landscape.
        await SelectLevelAsync(_levelId);
        if (_sceneLevelId != _levelId || !CanStart) return;

        _starting = true;
        var start = await _engine.StartAsync(_mode, PlayerName, seed);
        _starting = false;
        if (start.Failed) _failure = new($"Démarrage impossible : {start.Error}", InitializeAsync);
        if (!start.Value) return;

        await BeginRunAsync(_mode);
        if (_settings.LastMode != _mode || _settings.LastLevel != _levelId)
            await ApplySettingsAsync(new() { LastMode = _mode, LastLevel = _levelId });
    }

    /// <summary>A Voyage that cannot start leaves a note in the menus: Libre and Zen keep working.</summary>
    private async Task StartVoyageAsync(string chapterId)
    {
        if (!CanStart) return;
        _mode = JourneyMode.Voyage;
        _chapterId = chapterId;
        if (chapterId == _progress.Story.First.Id && !_settings.PremiseSeen)
        {
            Show(JourneyScreen.Premise);
            return;
        }

        _starting = true;
        _voyageNote = null;
        // Even when it cannot start, the engine has left the landscape that was there.
        _sceneLevelId = null;
        var start = await _engine.StartVoyageAsync(chapterId, PlayerName);
        _starting = false;
        if (!start.Value)
        {
            _voyageNote = start.Failed ? $"Le voyage n’a pas pu partir : {start.Error}" : "Le voyage n’a pas pu partir. Réessaie dans un instant.";
            // The prologue has no room for the note: the list of chapters shows it.
            if (_screen == JourneyScreen.Premise) ShowModes();
            return;
        }

        await BeginRunAsync(JourneyMode.Voyage);
        if (_settings.LastMode != JourneyMode.Voyage || _settings.LastChapter != chapterId)
            await ApplySettingsAsync(new() { LastMode = JourneyMode.Voyage, LastChapter = chapterId });
    }

    private async Task StartFromPremiseAsync()
    {
        if (!CanStart) return;
        if (!_settings.PremiseSeen) await ApplySettingsAsync(new() { PremiseSeen = true });
        await StartVoyageAsync(_progress.Story.First.Id);
    }

    private Task BeginRunAsync(JourneyMode mode)
    {
        _run = new(mode);
        _settingsOpen = false;
        // Off the start button, about to be removed: Space must reach the scene to jump.
        return _stage.TryFocusAsync();
    }

    // ------------------------------------------------------------------ end
    private void CloseRun(JourneyRunSummary summary, RunEnd end)
    {
        _paused = false;
        _progress = end.Progress;
        var arrived = end.Reason == RunEndReason.Arrival;
        // The Voyage goes on where it stopped, or from its beginning once it is over.
        if (summary.Chapter is { } chapter) _chapterId = arrived ? end.Progress.Story.First.Id : chapter.Id;
        Show(arrived ? JourneyScreen.Ending : JourneyScreen.Results);
    }
}
