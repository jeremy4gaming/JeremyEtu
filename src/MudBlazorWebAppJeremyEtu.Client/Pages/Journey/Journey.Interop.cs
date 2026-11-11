using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.JSInterop;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public partial class Journey
{
    // ------------------------------------------------------------------ JS → .NET
    [JSInvokable]
    public Task SetPaused(bool paused)
    {
        if (_disposed) return Task.CompletedTask;
        return InvokeAsync(() =>
        {
            _paused = paused;
            if (!paused) { _settingsOpen = false; _photo = false; }
            StateHasChanged();
        });
    }

    // runtime/PhotoMode.js: entered (button or P) / left (Échap, « Quitter »). On
    // leaving, the pause dialog returns and focus goes back to [Mode photo].
    [JSInvokable]
    public Task OnPhotoMode(bool active)
    {
        if (_disposed) return Task.CompletedTask;
        return InvokeAsync(() =>
        {
            if (_photo == active) return;
            _photo = active && Running && _paused;
            if (_photo) _settingsOpen = false;
            else if (Running && _paused) _focus = FocusTarget.Photo;
            StateHasChanged();
        });
    }

    // runtime/Input.js: the 0.6 s title hold completed (keyboard or scene pointer).
    [JSInvokable]
    public Task OnTitleHold()
    {
        if (_disposed) return Task.CompletedTask;
        return InvokeAsync(async () =>
        {
            if (_screen != JourneyScreen.Title || Running || _settingsOpen) return;
            await StartFromTitle();
            StateHasChanged();
        });
    }

    // Progression snapshot (MetaBridge onMeta, throttled, low frequency). Parsed
    // tolerantly: an unexpected shape keeps the previous view.
    [JSInvokable]
    public Task OnMeta(JsonElement snapshot)
    {
        if (_disposed) return Task.CompletedTask;
        var parsed = MetaView.Parse(snapshot);
        if (parsed is null) return Task.CompletedTask;
        return InvokeAsync(() =>
        {
            _meta = parsed;
            if (!Running) StateHasChanged();
        });
    }

    // Sent by runtime/Hud.js once per change to 'paused' or 'finished' (never during
    // play), and once more at 'finished' when the progression report arrives.
    [JSInvokable]
    public Task OnRunSummary(JourneyRunSummary summary)
    {
        if (_disposed || summary is null) return Task.CompletedTask;
        return InvokeAsync(() =>
        {
            _distance = summary.Distance; _coins = summary.Coins; _score = summary.Score;
            _best = summary.Best; _online = summary.Online; _mastery = summary.Mastery;
            _comboMultiplier = summary.ComboMultiplier; _comboPoints = summary.ComboPoints;
            _finalComboMultiplier = summary.FinalComboMultiplier; _finalComboPoints = summary.FinalComboPoints;
            if (summary.Mode is "libre" or "zen" or "voyage") _runMode = summary.Mode;
            if (summary.ChapterId is { Length: > 0 } chapterId) _runChapterId = chapterId;
            _runMemories = Math.Max(0, summary.MemoriesFound);
            _bestCombo = Math.Max(_bestCombo, Math.Max(summary.BestComboMultiplier, summary.FinalComboMultiplier));
            _bestCombo = Math.Max(_bestCombo, summary.MaxComboMultiplier);
            _runSeconds = Math.Max(0, summary.Seconds);
            _bestTrick = summary.BestTrick; _bestTrickPoints = summary.BestTrickPoints;
            _flows = summary.Flows; _closeCalls = summary.CloseCalls;
            if (summary.Phase == "finished")
            {
                _endReason = summary.Reason;
                var report = RunReport.Parse(summary.Meta);
                if (report is not null) _report = report;
                if (report?.BestMultiplier > _bestCombo) _bestCombo = report.BestMultiplier;
                // Voyage arrival (after chapter V) → the ending; any other end → results.
                var arrival = _runMode == "voyage" && (summary.Reason == "arrival" || _report?.Arrival == true);
                if (arrival)
                {
                    if (!_finished || _screen != JourneyScreen.Ending)
                    {
                        _finished = true;
                        EnterEnding();
                    }
                }
                else if (!_finished || _screen != JourneyScreen.Results)
                {
                    _finished = true;
                    EnterResults();
                }
                _ = AfterRunAsync();
            }
            StateHasChanged();
        });
    }

    public async ValueTask DisposeAsync()
    {
        GC.SuppressFinalize(this);
        _disposed = true;
        try
        {
            if (_module is not null)
            {
                await _module.InvokeVoidAsync("dispose");
                await _module.DisposeAsync();
            }
        }
        catch (Exception exception) when (exception is JSDisconnectedException or JSException or OperationCanceledException)
        {
        }
        finally
        {
            _self?.Dispose();
        }
    }
}
