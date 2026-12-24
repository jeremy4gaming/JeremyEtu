namespace JeremyEtu.Client.Components;

/// <summary>A 24 px icon in the current colour: lines, or a solid shape.</summary>
public sealed record IconShape(string Path, bool Solid = false);

internal static class Icons
{
    public static IconShape Back { get; } = new("M15 5l-7 7 7 7");
    public static IconShape Close { get; } = new("M6 6l12 12M18 6L6 18");
    public static IconShape Settings { get; } = new("M4 8h8M18 8h2M15 5v6M4 16h2M12 16h8M9 13v6");
    public static IconShape Play { get; } = new("M8 5.5v13l11-6.5z", Solid: true);
    public static IconShape Pause { get; } = new("M7 5.5h3.6v13H7zM13.4 5.5H17v13h-3.6z", Solid: true);
    public static IconShape Restart { get; } = new("M19 12a7 7 0 1 1-2.2-5.1M19 4v4.5h-4.5");
    public static IconShape Players { get; } = new("M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M16 5.3a3 3 0 0 1 0 5.4M17.5 14.3c1.6.8 2.6 2.4 3 4.7");
    public static IconShape FullScreen { get; } = new("M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5");
    public static IconShape LeaveFullScreen { get; } = new("M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5");
    public static IconShape Undo { get; } = new("M9 5l-5 5 5 5M4 10h10a5 5 0 0 1 0 10h-3");
    public static IconShape Redo { get; } = new("M15 5l5 5-5 5M20 10H10a5 5 0 0 0 0 10h3");
    public static IconShape Polygon { get; } = new("M12 4l8 6-3 9.5H7L4 10z");
    public static IconShape RemovePoint { get; } = new("M9 5h11v14H9l-6-7zM12 9.5l5 5M17 9.5l-5 5");
    public static IconShape Minus { get; } = new("M5 12h14");
    public static IconShape Plus { get; } = new("M12 5v14M5 12h14");
    public static IconShape Fit { get; } = new("M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 10h6v4H9z");
    public static IconShape Download { get; } = new("M12 4v11M7 10.5l5 5 5-5M5 20h14");
    public static IconShape Picture { get; } = new("M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9h.01");
    public static IconShape Warning { get; } = new("M12 8v5M12 16.5v.01M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z");
}
