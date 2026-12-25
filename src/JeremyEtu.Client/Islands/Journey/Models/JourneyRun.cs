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
/// <param name="Goals">The three challenges of Libre, or the three goals of the Voyage. Zen has none.</param>
/// <param name="Combo">The chain under way, still at stake.</param>
/// <param name="Chapter">Voyage: the chapter under the rider.</param>
/// <param name="End">Null when the run is only paused.</param>
public sealed record JourneyRunSummary(
    long Score, int Distance, double Seconds, int Coins, int BestCombo, TrickRecord? BestTrick, int Flows, int CloseCalls,
    IReadOnlyList<Goal> Goals, ComboChain? Combo, ChapterPlace? Chapter, int Online, RunEnd? End);

/// <summary>What to do in one run.</summary>
/// <param name="Count">How far it is; empty when it is all or nothing.</param>
public sealed record Goal(string Label, string Count, bool Done);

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
/// <param name="Chapters">Those completed in this run of the Voyage.</param>
/// <param name="Libre">Null out of Libre.</param>
public sealed record RunReport(
    XpBySource Xp, int? LevelUp, IReadOnlyList<string> Missions, IReadOnlyList<string> Achievements, IReadOnlyList<string> Cosmetics,
    IReadOnlyList<string> Biomes, IReadOnlyList<FinishedChapter> Chapters, LibreReport? Libre);

public sealed record XpBySource(
    int Distance, int Challenges, int Combo, int Medals, int Records, int Missions, int Chapter, int Memories, int Achievements)
{
    public int Total => Distance + Challenges + Combo + Medals + Records + Missions + Chapter + Memories + Achievements;
}

/// <summary>What only a run of Libre has.</summary>
/// <param name="Seed">Gives the same terrain again.</param>
/// <param name="Previous">The record of the landscape as it was before this run.</param>
public sealed record LibreReport(uint Seed, LevelRecord? Previous);

/// <summary>A chapter completed in a run.</summary>
/// <param name="NewBest">An earlier time was beaten.</param>
public sealed record FinishedChapter(string Id, double Seconds, bool NewBest, int MemoriesFound, int MemoriesTotal);
