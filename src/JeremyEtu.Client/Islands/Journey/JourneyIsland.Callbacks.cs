using JeremyEtu.Client.Interop;
using JeremyEtu.Client.Islands.Journey.Models;
using Microsoft.JSInterop;

namespace JeremyEtu.Client.Islands.Journey;

/// <summary>Called by the engine, a few times per run and never during play.</summary>
public sealed partial class JourneyIsland
{
    /// <summary>The run pauses, just after its summary, or goes on.</summary>
    [JSInvokable]
    public Task SetPaused(bool paused) => UpdateAsync(() =>
    {
        _paused = paused;
        _photo = false;
        _leftPhoto = false;
        if (paused) return Task.CompletedTask;
        _settingsOpen = false;
        // The scene, not the pause button: a focused button would swallow Space.
        return _stage.TryFocusAsync();
    });

    /// <summary>Photo mode hides the pause dialog, then gives it back. The run stays paused.</summary>
    [JSInvokable]
    public Task OnPhotoMode(bool active) => UpdateAsync(() =>
    {
        _photo = active;
        _leftPhoto = !active;
        _settingsOpen = false;
    });

    /// <summary>Space, or the landscape, was held long enough on the title screen.</summary>
    [JSInvokable]
    public Task OnTitleHold() => UpdateAsync(() =>
        _screen == JourneyScreen.Title && !_settingsOpen ? StartFromTitleAsync() : Task.CompletedTask);

    /// <summary>The run is about to pause, or is over.</summary>
    [JSInvokable]
    public Task OnRunSummary(JourneyRunSummary summary) => UpdateAsync(() =>
    {
        if (_run is not { Finished: false } run) return;
        _run = run with { Summary = summary };
        if (summary.End is { } end) CloseRun(summary, end);
    });

    private Task UpdateAsync(Action update) => UpdateAsync(() =>
    {
        update();
        return Task.CompletedTask;
    });

    private Task UpdateAsync(Func<Task> update) => _disposed ? Task.CompletedTask : InvokeAsync(async () =>
    {
        // Like an event handler: once for what changed at once, once for the end of the work.
        var pending = update();
        StateHasChanged();
        if (pending.IsCompletedSuccessfully) return;
        await pending;
        if (!_disposed) StateHasChanged();
    });
}
