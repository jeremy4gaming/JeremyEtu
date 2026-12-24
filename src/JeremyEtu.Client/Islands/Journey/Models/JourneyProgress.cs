namespace JeremyEtu.Client.Islands.Journey.Models;

/// <summary>What the menus need to open.</summary>
public sealed record JourneyStart(IReadOnlyList<JourneyLevel> Levels, JourneyProgress Progress);

/// <summary>
/// Where the player stands, computed by <c>meta/progression/views.ts</c>. The types of this folder are the messages of the
/// engine as they are: <c>tests/shared/journey</c> has one of each, checked from both sides.
/// </summary>
public sealed record JourneyProgress(
    PlayerProfile Profile,
    IReadOnlyList<Mission> Missions,
    IReadOnlyList<Biome> Biomes,
    IReadOnlyList<Chapter> Chapters,
    IReadOnlyList<MedalStep> Medals,
    int Unseen,
    AchievementCount Achievements,
    bool FirstLaunch)
{
    public JourneyStory Story => field ??= new(Chapters);

    public Biome Biome(string levelId) => Biomes.Single(biome => biome.LevelId == levelId);
}

/// <summary>The level, and the way to the next one.</summary>
/// <param name="Needed">Experience from this level to the next one: 0 at the last.</param>
public sealed record PlayerProfile(int Level, int Into, int Needed, int Stars, string Title)
{
    public bool Capped => Needed == 0;
}

/// <summary>One of the three goals to reach over the runs.</summary>
/// <param name="Echo">Completed once already: it comes back for half of its experience.</param>
/// <param name="Hint">Shown after a few runs without any progress.</param>
public sealed record Mission(
    string Id, string ScopeLabel, string Text, string? BiomeName, int Progress, int Target, bool Echo, int Xp, string? RewardName, string? Hint);

/// <summary>A landscape of Libre and Zen.</summary>
/// <param name="Hint">What opens it.</param>
/// <param name="Record">Null until the first run.</param>
public sealed record Biome(string LevelId, bool Unlocked, string Hint, LevelRecord? Record);

/// <summary>The best of Libre in one landscape.</summary>
/// <param name="Seed">Gives the terrain of the best score again.</param>
/// <param name="Ghost">The run of the best score is stored too, to ride against it.</param>
public sealed record LevelRecord(
    long Score, int Distance, double Seconds, int Combo, TrickRecord? Trick, Medal? Medal, uint Seed, bool Ghost);

public sealed record TrickRecord(string Name, int Points);

public sealed record Medal(int Tier, string Name);

/// <summary>The score that earns a medal.</summary>
public sealed record MedalStep(int Tier, string Name, long Score);

public sealed record AchievementCount(int Unlocked, int Total);

public sealed record Chapter(
    string Id, string Numeral, string Title, string LevelId, string Time, string? Arrival,
    bool Unlocked, bool Completed, int MemoriesFound, int MemoriesTotal, double BestSeconds);
