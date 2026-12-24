using System.Numerics;

namespace JeremyEtu.Client.Islands.Journey.Models;

/// <summary>A run of Libre beside the record that it found in its landscape: what it beat, and the medal that it earned.</summary>
public sealed class LibreResult(JourneyRunSummary summary, LevelRecord? previous, IReadOnlyList<MedalStep> medals)
{
    /// <summary>Null when the score earns none.</summary>
    public MedalStep? Medal { get; } = medals.LastOrDefault(medal => summary.Score >= medal.Score);

    public MedalStep? NextMedal { get; } = medals.FirstOrDefault(medal => summary.Score < medal.Score);

    public bool IsMedalNew => Medal is { } medal && medal.Tier > (previous?.Medal?.Tier ?? 0);

    public bool IsFirstRecord => previous is null;

    /// <summary>The score that stays the one to beat.</summary>
    public long? HeldScore => ScoreGain is null && previous is { Score: > 0 and var score } ? score : null;

    public long? ScoreGain => Gain(summary.Score, previous?.Score);

    public int? DistanceGain => Gain(summary.Distance, previous?.Distance);

    public double? SecondsGain => Gain(summary.Seconds, previous?.Seconds);

    public int? ComboGain => Gain(summary.BestCombo, previous?.Combo);

    public int? TrickGain => Gain(summary.BestTrick?.Points ?? 0, previous?.Trick?.Points);

    /// <summary>What was added to an earlier record: a very first one beats nothing.</summary>
    private static T? Gain<T>(T now, T? before)
        where T : struct, INumber<T> => before is { } record && record > T.Zero && now > record ? now - record : null;
}
