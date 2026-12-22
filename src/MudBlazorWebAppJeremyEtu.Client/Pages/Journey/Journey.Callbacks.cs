using System.Text.Json;
using Microsoft.JSInterop;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

/// <summary>Called by the engine, a few times per run and never during play.</summary>
public sealed partial class Journey
{
    [JSInvokable]
    public Task SetPaused(bool paused) => UpdateAsync(() => SetPauseState(paused));

    /// <summary>Photo mode was entered (button or P) or left (Escape or « Quitter »).</summary>
    [JSInvokable]
    public Task OnPhotoMode(bool active) => UpdateAsync(() => SetPhotoState(active));

    /// <summary>Space, or the landscape, was held long enough on the title screen.</summary>
    [JSInvokable]
    public Task OnTitleHold() => UpdateAsync(() =>
        _screen == JourneyScreen.Title && !Running && !_settingsOpen ? StartFromTitleAsync() : Task.CompletedTask);

    /// <summary>The progression changed. It is only shown in the menus: a run is never slowed down by a render.</summary>
    [JSInvokable]
    public Task OnMeta(JsonElement snapshot) => _disposed ? Task.CompletedTask : InvokeAsync(() =>
    {
        _meta = MetaView.Parse(snapshot) ?? _meta;
        if (!Running) StateHasChanged();
    });

    /// <summary>The run was paused or finished. A second « finished » may follow with the progression report.</summary>
    [JSInvokable]
    public Task OnRunSummary(JourneyRunSummary summary) => UpdateAsync(() =>
    {
        if (_run is not { } run) return Task.CompletedTask;
        var arrived = run.Arrived;
        var ends = run.Apply(summary);
        _best = summary.Best;
        if (!ends) return Task.CompletedTask;
        // A later summary completes the results, it does not bring back a player who left them.
        if (!run.Finished || run.Arrived != arrived) Finish(run);
        return RefreshAfterRunAsync(run);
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
