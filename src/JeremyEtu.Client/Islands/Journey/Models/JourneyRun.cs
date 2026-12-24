using System.Text.Json.Serialization;
using JeremyEtu.Client.Interop;

namespace JeremyEtu.Client.Islands.Journey.Models;

/// <summary>The run under way, then the last one.</summary>
/// <param name="Mode">Never changes during a run.</param>
/// <param name="Summary">Null until its first pause, or its end: nothing crosses while it is played.</param>
public sealed record JourneyRun(JourneyMode Mode, JourneyRunSummary? Summary = null)
{
    public bool Finished => Summary?.End is not null;
}

/// <summary>Sent by <c>runtime/hud/summary.ts</c> when the run pauses or ends.</summary>
/// <param name="GoalsDone">Out of the three challenges of Libre.</param>
/// <param name="Combo">The chain under way, still at stake.</param>
/// <param name="FinalCombo">The one that the end of the run put in the bank.</param>
/// <param name="Chapter">Voyage: the chapter under the rider.</param>
/// <param name="End">Null when the run is only paused.</param>
public sealed record JourneyRunSummary(
    long Score, int Distance, double Seconds, int Coins, int BestCombo, TrickRecord? BestTrick, int Flows, int CloseCalls, int GoalsDone,
    ComboChain? Combo, ComboChain? FinalCombo, ChapterPlace? Chapter, int Online, RunEnd? End);

public sealed record ComboChain(int Multiplier, int Points);

/// <summary>Where a run of the Voyage stands.</summary>
/// <param name="Id">Of the chapter.</param>
/// <param name="MemoriesFound">In this run or in an earlier one.</param>
public sealed record ChapterPlace(string Id, int MemoriesFound);

[JsonConverter(typeof(WireEnumConverter<RunEndReason>))]
public enum RunEndReason
{
    /// <summary>The player asked for it.</summary>
    Quit,

    /// <summary>The storm caught the rider.</summary>
    Storm,

    /// <summary>The last chapter was completed.</summary>
    Arrival
}

/// <summary>How a run ended, and what it changed.</summary>
/// <param name="Reason">Why it is over.</param>
/// <param name="Report">Null in Zen, which earns nothing.</param>
/// <param name="Progress">Where the player stands from now on.</param>
public sealed record RunEnd(RunEndReason Reason, RunReport? Report, JourneyProgress Progress);

/// <summary>What a run brought. The missions and the rewards come by their names.</summary>
/// <param name="LevelUp">The new level, when there is one.</param>
public sealed record RunReport(
    XpBySource Xp, int? LevelUp, IReadOnlyList<string> Missions, IReadOnlyList<string> Achievements, IReadOnlyList<string> Cosmetics,
    IReadOnlyList<string> Biomes, LibreReport? Libre, VoyageReport? Voyage);

public sealed record XpBySource(
    int Distance, int Challenges, int Combo, int Medals, int Records, int Missions, int Chapter, int Memories, int Achievements)
{
    public int Total => Distance + Challenges + Combo + Medals + Records + Missions + Chapter + Memories + Achievements;
}

/// <summary>What only a run of Libre has.</summary>
/// <param name="Seed">Gives the same terrain again.</param>
/// <param name="Previous">The record of the landscape as it was before this run.</param>
public sealed record LibreReport(uint Seed, LevelRecord? Previous, IReadOnlyList<ChallengeResult> Challenges);

/// <summary>One of the three challenges drawn for a run of Libre.</summary>
/// <param name="Progress">How far it went; null once done, or when it is all or nothing.</param>
public sealed record ChallengeResult(string Label, bool Done, string? Progress, int Xp);

/// <summary>What only a run of the Voyage has.</summary>
/// <param name="Chapters">Those completed in this run.</param>
/// <param name="Memories">Found in this run, even if they already were in an earlier one.</param>
public sealed record VoyageReport(IReadOnlyList<FinishedChapter> Chapters, int Memories);

/// <summary>A chapter completed in a run.</summary>
/// <param name="NewBest">An earlier time was beaten.</param>
public sealed record FinishedChapter(string Id, double Seconds, bool NewBest, int MemoriesFound, int MemoriesTotal);
