using System.Text.Json.Serialization;
using MudBlazorWebAppJeremyEtu.Client.Interop;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

[JsonConverter(typeof(WireEnumConverter<TouchButtonSide>))]
public enum TouchButtonSide { Right, Left, Hidden }

[JsonConverter(typeof(WireEnumConverter<MotionPreference>))]
public enum MotionPreference { System, On, Off }

[JsonConverter(typeof(WireEnumConverter<HudContrast>))]
public enum HudContrast { Standard, High }

[JsonConverter(typeof(WireEnumConverter<StatePalette>))]
public enum StatePalette { Standard, Colorblind }

[JsonConverter(typeof(WireEnumConverter<JumpMode>))]
public enum JumpMode { Hold, Toggle }

[JsonConverter(typeof(WireEnumConverter<SubtitleSize>))]
public enum SubtitleSize { S, M, L }

[JsonConverter(typeof(WireEnumConverter<GraphicsQuality>))]
public enum GraphicsQuality { Auto, Full, Reduced }

/// <summary>Player settings, normalized and stored by <c>runtime/Settings.ts</c>.</summary>
public sealed record JourneySettings
{
    public bool Sound { get; init; } = true;

    public JourneyVolumes Volumes { get; init; } = new();

    public TouchButtonSide TouchButton { get; init; }

    public MotionPreference ReducedMotion { get; init; }

    public JourneyMode LastMode { get; init; }

    public string? LastLevel { get; init; }

    public string? LastChapter { get; init; }

    public bool PremiseSeen { get; init; }

    /// <summary>Text size in percent: 100, 125 or 150.</summary>
    public int TextSize { get; init; } = 100;

    public HudContrast HudContrast { get; init; }

    public StatePalette Palette { get; init; }

    public JumpMode JumpMode { get; init; }

    public SubtitleSize SubtitleSize { get; init; } = SubtitleSize.M;

    public GraphicsQuality Graphics { get; init; }

    internal JourneySettings With(JourneySettingsPatch patch) => this with
    {
        Sound = patch.Sound ?? Sound,
        Volumes = patch.Volumes is { } volumes ? Volumes.With(volumes) : Volumes,
        TouchButton = patch.TouchButton ?? TouchButton,
        ReducedMotion = patch.ReducedMotion ?? ReducedMotion,
        LastMode = patch.LastMode ?? LastMode,
        LastLevel = patch.LastLevel ?? LastLevel,
        LastChapter = patch.LastChapter ?? LastChapter,
        PremiseSeen = patch.PremiseSeen ?? PremiseSeen,
        TextSize = patch.TextSize ?? TextSize,
        HudContrast = patch.HudContrast ?? HudContrast,
        Palette = patch.Palette ?? Palette,
        JumpMode = patch.JumpMode ?? JumpMode,
        SubtitleSize = patch.SubtitleSize ?? SubtitleSize,
        Graphics = patch.Graphics ?? Graphics
    };
}

/// <summary>Volumes from 0 to 100.</summary>
public sealed record JourneyVolumes
{
    public int Master { get; init; } = 100;

    public int Music { get; init; } = 100;

    public int Sfx { get; init; } = 100;

    public int Ambient { get; init; } = 35;

    internal JourneyVolumes With(JourneyVolumesPatch patch) => this with
    {
        Master = patch.Master ?? Master,
        Music = patch.Music ?? Music,
        Sfx = patch.Sfx ?? Sfx,
        Ambient = patch.Ambient ?? Ambient
    };
}

/// <summary>Only the settings that change: the engine merges them into the stored ones, so two tabs do not overwrite each other.</summary>
[JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
public sealed record JourneySettingsPatch
{
    public bool? Sound { get; init; }

    public JourneyVolumesPatch? Volumes { get; init; }

    public TouchButtonSide? TouchButton { get; init; }

    public MotionPreference? ReducedMotion { get; init; }

    public JourneyMode? LastMode { get; init; }

    public string? LastLevel { get; init; }

    public string? LastChapter { get; init; }

    public bool? PremiseSeen { get; init; }

    public int? TextSize { get; init; }

    public HudContrast? HudContrast { get; init; }

    public StatePalette? Palette { get; init; }

    public JumpMode? JumpMode { get; init; }

    public SubtitleSize? SubtitleSize { get; init; }

    public GraphicsQuality? Graphics { get; init; }
}

[JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
public sealed record JourneyVolumesPatch
{
    public int? Master { get; init; }

    public int? Music { get; init; }

    public int? Sfx { get; init; }

    public int? Ambient { get; init; }
}
