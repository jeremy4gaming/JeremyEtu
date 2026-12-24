namespace JeremyEtu.Client.Islands.Journey.Models;

/// <summary>What the player has earned over the runs.</summary>
/// <param name="Records">One for each landscape ridden in Libre.</param>
public sealed record CollectionView(
    IReadOnlyList<Cosmetic> Cosmetics,
    IReadOnlyList<Achievement> Achievements,
    IReadOnlyList<BiomeRecord> Records,
    LifetimeTotals Lifetime,
    int Stars,
    IReadOnlyList<StarReward> StarRewards);

/// <summary>Something to wear: a scarf, a board, a trail or an outfit.</summary>
/// <param name="Color">Null when it takes the color of the landscape.</param>
/// <param name="Hint">How to get it; null once it is there.</param>
public sealed record Cosmetic(string Id, string SlotLabel, string Name, string? Color, bool Owned, bool Equipped, bool Unseen, string? Hint);

public sealed record Achievement(string Id, string Name, string Text, int Xp, bool Unlocked);

public sealed record BiomeRecord(string Name, LevelRecord Record);

/// <summary>Counted from run to run.</summary>
public sealed record LifetimeTotals(
    int LibreRuns, long BestScore, double LongestStorm, double StormSeconds, int Tricks, int BackFlips, int MaxTurns, int Flows,
    double FlowSeconds, int Chasms, int Hazards, int CloseCalls, int Perfects, int Challenges, int ChallengeSets);

/// <summary>What a number of stars gives, past the last level.</summary>
/// <param name="IsTitle">A title for the player, or an item of the collection.</param>
public sealed record StarReward(int Stars, bool IsTitle, string Name, bool Reached);
