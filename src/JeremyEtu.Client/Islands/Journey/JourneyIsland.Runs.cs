using System.Diagnostics.CodeAnalysis;
using JeremyEtu.Client.Interop;
using JeremyEtu.Client.Islands.Journey.Models;

namespace JeremyEtu.Client.Islands.Journey;

public sealed partial class JourneyIsland
{
    private JourneyRun? _run;
    private bool _starting;
    private bool _paused;

    /// <summary>The photo mode hides the pause, where the run stays.</summary>
    private bool _photo;

    private bool Running => _run is { Finished: false };

    [MemberNotNullWhen(true, nameof(_progress))]
    private bool CanStart => _progress is not null && !_starting && !Running && Place?.Lock is null;

    private Task StartAsync() => StartAsync(null);

    private Task ReplayAsync(uint seed) => StartAsync(seed);

    private async Task StartAsync(uint? seed)
    {
        if (!CanStart) return;
        if (_mode == JourneyMode.Voyage && _chapterId == _progress.Story.First.Id && !_settings.PremiseSeen)
        {
            _screen = JourneyScreen.Premise;
            return;
        }

        _starting = true;
        _error = null;
        var start = _mode == JourneyMode.Voyage ? await StartVoyageAsync() : await StartRunAsync(seed);
        _starting = false;
        if (start.Value)
        {
            await BeginRunAsync();
        }
        else if (start.Status != ScriptStatus.Closed)
        {
            _error ??= $"Impossible de partir : {(start.Failed ? start.Error : "le paysage n’est pas prêt.")}";
            // The prologue has no room for it.
            if (_screen == JourneyScreen.Premise) _screen = JourneyScreen.Title;
        }
    }

    /// <summary>Libre or Zen.</summary>
    private async Task<ScriptResult<bool>> StartRunAsync(uint? seed)
    {
        // It can still be on its way, or there can be another one after a Voyage.
        await ShowPlaceAsync();
        return _error is null ? await _engine.StartAsync(_mode, PlayerName, seed) : default;
    }

    private Task<ScriptResult<bool>> StartVoyageAsync()
    {
        // The Voyage goes through the landscapes by itself: nobody knows which one it leaves behind it.
        _sceneLevelId = null;
        return _engine.StartVoyageAsync(_chapterId, PlayerName);
    }

    private string PlayerName => _playerName?.Trim() ?? "";

    private async Task StartFromPremiseAsync()
    {
        if (!CanStart) return;
        await ApplySettingsAsync(new() { PremiseSeen = true });
        await StartAsync();
    }

    private async Task BeginRunAsync()
    {
        _run = new(_mode);
        // Off the button that is about to go: Space has to reach the scene to jump.
        await _stage.TryFocusAsync();
        JourneySettingsPatch choice = _mode == JourneyMode.Voyage
            ? new() { LastMode = _mode, LastChapter = _chapterId }
            : new() { LastMode = _mode, LastLevel = _levelId };
        if (_settings.With(choice) != _settings) await ApplySettingsAsync(choice);
    }

    private void CloseRun(JourneyRunSummary summary, RunEnd end)
    {
        _paused = false;
        _progress = end.Progress;
        var arrived = end.Reason == RunEndReason.Arrival;
        // The Voyage goes on where it stopped, or from its beginning once it is over.
        if (summary.Chapter is { } chapter) _chapterId = arrived ? end.Progress.Story.First.Id : chapter.Id;
        _screen = arrived ? JourneyScreen.Ending : JourneyScreen.Results;
    }

    private Task ShowTitleAsync()
    {
        _screen = JourneyScreen.Title;
        return ShowPlaceAsync();
    }
}
