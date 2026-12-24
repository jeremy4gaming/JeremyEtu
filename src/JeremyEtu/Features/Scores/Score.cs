using JeremyEtu.Contracts;

namespace JeremyEtu.Features.Scores;

/// <summary>A run kept for the ranking of its course.</summary>
internal sealed class Score
{
    public required string Id { get; init; }
    public required string PlayerName { get; init; }
    public required string LevelId { get; init; }
    public int Attempts { get; init; }
    public int Percentage { get; init; }
    public DateTimeOffset CompletedAtUtc { get; init; }

    public ScoreDto ToDto() => new(PlayerName, Attempts, Percentage);
}
