namespace JeremyEtu.Client.Islands.Immersive.Models;

/// <summary>A tab of the menu: the levels of one range of difficulty.</summary>
public sealed record LevelWorld(string Label, int Easiest, int Hardest)
{
    public static IReadOnlyList<LevelWorld> All { get; } =
    [
        new("Facile", 1, 3),
        new("Moyen", 4, 6),
        new("Difficile", 7, 10)
    ];

    internal static LevelWorld? Of(GameLevel? level) => level is null ? null : All.FirstOrDefault(world => world.Contains(level));

    internal IEnumerable<GameLevel> Pick(IEnumerable<GameLevel> levels) => levels
        .Where(Contains)
        .OrderBy(level => level.Difficulty)
        .ThenBy(level => level.Name, StringComparer.Ordinal);

    private bool Contains(GameLevel level) => level.Difficulty >= Easiest && level.Difficulty <= Hardest;
}
