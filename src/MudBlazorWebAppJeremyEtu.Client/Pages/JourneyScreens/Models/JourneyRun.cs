using System.Numerics;
using System.Text.Json;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

/// <summary>Sent by <c>runtime/hud/summary.ts</c> when the run pauses or ends, never during play.</summary>
public sealed record JourneyRunSummary
{
    public string Phase { get; init; } = "";

    public JourneyMode? Mode { get; init; }

    public string? Reason { get; init; }

    public int Distance { get; init; }

    public int Score { get; init; }

    public int Coins { get; init; }

    public int Best { get; init; }

    public int Online { get; init; } = 1;

    /// <summary>One bit per challenge completed.</summary>
    public int Mastery { get; init; }

    public int ComboMultiplier { get; init; }

    public int ComboPoints { get; init; }

    public int FinalComboMultiplier { get; init; }

    public int FinalComboPoints { get; init; }

    public int BestComboMultiplier { get; init; }

    public double Seconds { get; init; }

    public string? BestTrick { get; init; }

    public int BestTrickPoints { get; init; }

    public int Flows { get; init; }

    public int CloseCalls { get; init; }

    public string? ChapterId { get; init; }

    public int MemoriesFound { get; init; }

    /// <summary>Progression report, read by <see cref="RunReport"/>; it may come in a second summary.</summary>
    public JsonElement Meta { get; init; }
}

/// <summary>The current run, then the last one once it is finished.</summary>
public sealed class JourneyRun(JourneyMode mode, MetaChapter? chapter = null)
{
    internal const string ArrivalReason = "arrival";
    private const string StormReason = "storm";
    private const string FinishedPhase = "finished";

    public JourneyMode Mode { get; private set; } = mode;

    public string? ChapterId { get; private set; } = chapter?.Id;

    public JourneyRunSummary Summary { get; private set; } = new() { MemoriesFound = chapter?.MemoriesFound ?? 0 };

    public RunReport? Report { get; private set; }

    public bool Finished { get; private set; }

    public int BestCombo { get; private set; }

    public string? EndReason { get; private set; }

    public int MasteryCount => BitOperations.PopCount((uint)Summary.Mastery);

    /// <summary>The run ended because the storm caught the rider.</summary>
    public bool StormEnded => Mode == JourneyMode.Libre && EndReason == StormReason;

    /// <summary>The last chapter was completed.</summary>
    public bool Arrived => Mode == JourneyMode.Voyage && (EndReason == ArrivalReason || Report is { Arrival: true });

    /// <summary>Takes a summary into account and tells whether it ends the run.</summary>
    internal bool Apply(JourneyRunSummary summary)
    {
        Summary = summary;
        Mode = summary.Mode ?? Mode;
        if (summary.ChapterId is { Length: > 0 } chapterId) ChapterId = chapterId;
        BestCombo = Math.Max(BestCombo, Math.Max(summary.BestComboMultiplier, summary.FinalComboMultiplier));
        if (summary.Phase != FinishedPhase) return false;

        EndReason = summary.Reason;
        Report = RunReport.Parse(summary.Meta) ?? Report;
        BestCombo = Math.Max(BestCombo, Report?.BestMultiplier ?? 0);
        return true;
    }

    public void Finish() => Finished = true;
}
