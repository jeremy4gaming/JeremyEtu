namespace MudBlazorWebAppJeremyEtu.Client.Pages.ImmersiveScreens.Models;

/// <summary>A tab of the menu: the levels of one range of difficulty.</summary>
public sealed record LevelWorld(string Key, string Label, int Easiest, int Hardest)
{
    public static IReadOnlyList<LevelWorld> All { get; } =
    [
        new("easy", "Facile", 1, 3),
        new("medium", "Moyen", 4, 6),
        new("hard", "Difficile", 7, 10)
    ];

    internal static LevelWorld? Of(GameLevel? level) => level is null ? null : All.FirstOrDefault(world => world.Contains(level));

    internal IEnumerable<GameLevel> Pick(IEnumerable<GameLevel> levels) => levels
        .Where(Contains)
        .OrderBy(level => level.Difficulty)
        .ThenBy(level => level.Name, StringComparer.CurrentCulture);

    private bool Contains(GameLevel level) => level.Difficulty >= Easiest && level.Difficulty <= Hardest;
}
