using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Scores;

internal sealed class Score
{
    public required string Id { get; init; }
    public required string PlayerId { get; init; }
    public required string PlayerName { get; init; }
    public required string LevelId { get; init; }
    public required string LevelName { get; init; }
    public int Attempts { get; init; }
    public int Accuracy { get; init; }
    public int Percentage { get; init; }
    public int Stars { get; init; }
    public DateTimeOffset CompletedAtUtc { get; init; }
    public bool IsVerified { get; init; }

    public ScoreDto ToDto() =>
        new(Id, PlayerId, PlayerName, LevelId, LevelName, Attempts, Accuracy, Percentage, Stars, CompletedAtUtc, IsVerified);
}
