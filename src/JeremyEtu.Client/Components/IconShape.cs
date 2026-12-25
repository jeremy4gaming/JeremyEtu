namespace JeremyEtu.Client.Components;

/// <summary>A 24 px icon in the current colour: lines, or a solid shape.</summary>
public sealed record IconShape(string Path, bool Solid = false);

internal static class Icons
{
    public static IconShape Back { get; } = new("M15 5l-7 7 7 7");
    public static IconShape Next { get; } = new("M9 5l7 7-7 7");
    public static IconShape Close { get; } = new("M6 6l12 12M18 6L6 18");
    public static IconShape Settings { get; } = new("M4 8h8M18 8h2M15 5v6M4 16h2M12 16h8M9 13v6");
    public static IconShape Play { get; } = new("M8 5.5v13l11-6.5z", Solid: true);
    public static IconShape Restart { get; } = new("M19 12a7 7 0 1 1-2.2-5.1M19 4v4.5h-4.5");
    public static IconShape Courses { get; } = new("M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", Solid: true);
    public static IconShape Ranking { get; } = new("M4 20v-7h5v7zM9.5 20V6h5v14zM15 20v-9h5v9z", Solid: true);
    public static IconShape Sound { get; } = new("M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11");
    public static IconShape Muted { get; } = new("M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5");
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
    public static IconShape Notebook { get; } = new("M4 5.5c3-1 5.5-1 8 1 2.5-2 5-2 8-1V19c-3-1-5.5-1-8 1-2.5-2-5-2-8-1zM12 6.5V20");
    public static IconShape Photo { get; } = new("M4 8.5V4h4.5M15.5 4H20v4.5M20 15.5V20h-4.5M8.5 20H4v-4.5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z");
    public static IconShape Flag { get; } = new("M6 21V4h11l-2 4 2 4H6");
    public static IconShape Lock { get; } = new("M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3");
    public static IconShape Check { get; } = new("M5 12.5l4.5 4.5L19 7");
    public static IconShape Ring { get; } = new("M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0z");
    public static IconShape Star { get; } = new("M12 4l2.4 5 5.3.6-4 3.6 1.1 5.3L12 16l-4.8 2.5 1.1-5.3-4-3.6 5.3-.6z", Solid: true);
    public static IconShape Swap { get; } = new("M5 9h13l-3.5-3.5M19 15H6l3.5 3.5");
    public static IconShape Warning { get; } = new("M12 8v5M12 16.5v.01M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z");
}
