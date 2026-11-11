using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.JSInterop;
using MudBlazorWebAppJeremyEtu.Client.Services;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public partial class Journey
{
    // ------------------------------------------------------------------ settings
    // Settings are merged, persisted and applied in JS (runtime/Settings.js).
    private async Task ApplySettings(object partial)
    {
        if (_module is null) return;
        try { await _module.InvokeVoidAsync("applySettings", partial); }
        catch (JSException exception) { await Console.Error.WriteLineAsync(exception.ToString()); }
    }

    private Task ToggleSound()
    {
        _settings.Sound = !_settings.Sound;
        return ApplySettings(new { sound = _settings.Sound });
    }

    private void ToggleSettings() => _settingsOpen = !_settingsOpen;

    private Task SetVolume(string channel, ChangeEventArgs args)
    {
        if (!int.TryParse(args.Value?.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var value)) return Task.CompletedTask;
        value = Math.Clamp(value, 0, 100);
        switch (channel)
        {
            case "master": _settings.Volumes.Master = value; break;
            case "music": _settings.Volumes.Music = value; break;
            case "sfx": _settings.Volumes.Sfx = value; break;
            case "ambient": _settings.Volumes.Ambient = value; break;
            default: return Task.CompletedTask;
        }
        return ApplySettings(new { volumes = new Dictionary<string, int>(StringComparer.Ordinal) { [channel] = value } });
    }

    private Task SetTouchButton(string mode)
    {
        _settings.TouchButton = mode;
        return ApplySettings(new { touchButton = mode });
    }

    private Task SetReducedMotion(string mode)
    {
        _settings.ReducedMotion = mode;
        return ApplySettings(new { reducedMotion = mode });
    }

    private Task SetJumpMode(string mode)
    {
        if (mode is not ("hold" or "toggle")) return Task.CompletedTask;
        _settings.JumpMode = mode;
        return ApplySettings(new { jumpMode = mode });
    }

    private Task SetTextSize(string value)
    {
        if (!int.TryParse(value, System.Globalization.CultureInfo.InvariantCulture, out var size) || size is not (100 or 125 or 150)) return Task.CompletedTask;
        _settings.TextSize = size;
        return ApplySettings(new { textSize = size });
    }

    private Task SetContrast(string mode)
    {
        if (mode is not ("standard" or "high")) return Task.CompletedTask;
        _settings.HudContrast = mode;
        return ApplySettings(new { hudContrast = mode });
    }

    private Task SetPalette(string mode)
    {
        if (mode is not ("standard" or "colorblind")) return Task.CompletedTask;
        _settings.Palette = mode;
        return ApplySettings(new { palette = mode });
    }

    private Task SetSubtitleSize(string size)
    {
        if (size is not ("s" or "m" or "l")) return Task.CompletedTask;
        _settings.SubtitleSize = size;
        return ApplySettings(new { subtitleSize = size });
    }

    // Effects tier (PerformanceAgent): Render.js re-resolves it on the next frame.
    private Task SetGraphics(string mode)
    {
        if (mode is not ("auto" or "full" or "reduced")) return Task.CompletedTask;
        _settings.Graphics = mode;
        return ApplySettings(new { graphics = mode });
    }

    private async Task ArtSetting(string setting, ChangeEventArgs args)
    {
        if (_module is not null && double.TryParse(args.Value?.ToString(), System.Globalization.NumberStyles.Float,
            System.Globalization.CultureInfo.InvariantCulture, out var value))
            await _module.InvokeVoidAsync("setArtSetting", setting, value);
    }

    private async Task EndRun()
    {
        if (_module is null || !Running) return;
        await _module.InvokeVoidAsync("endRun");
        // Values already come from the pause summary; OnRunSummary('finished') adds the banked combo and the report.
        _finished = true;
        EnterResults();
    }

    private async Task TogglePause()
    {
        if (_photo) return;
        if (_module is not null && Running)
            _paused = await _module.InvokeAsync<bool>("togglePause");
        if (!_paused) _settingsOpen = false;
    }

    // Photo mode (R3): JS owns the camera, toolbar and capture; the run stays paused.
    // The export may be missing until GameDirector wires it: TryCall logs and returns false.
    private async Task EnterPhoto()
    {
        if (_photo || !_paused || !Running) return;
        if (await TryCall<bool>("enterPhoto"))
        {
            _photo = true;
            _settingsOpen = false;
        }
    }

    private static string FriendlyError(JSException exception) => ErrorText.FirstLine(exception.Message);

}
