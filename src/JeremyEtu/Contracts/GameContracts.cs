using System.ComponentModel.DataAnnotations;

namespace JeremyEtu.Contracts;

public enum GameObjectType
{
    Block,
    Spike,
    Saw,
    Pad,
    Ring,
    Portal,
    Coin,
    Decoration
}

public sealed record LevelMetadata(
    string Id,
    string Name,
    string Author,
    string Version,
    int Difficulty,
    double Length,
    string Theme,
    bool IsPublished,
    DateTimeOffset UpdatedAtUtc);

public sealed record LevelObjectDto(
    string Id,
    GameObjectType Type,
    double X,
    double Y,
    double Width,
    double Height,
    double Rotation,
    string? Color,
    bool Solid,
    string? Payload,
    int ZIndex);

public sealed record LevelDto(
    LevelMetadata Metadata,
    IReadOnlyList<LevelObjectDto> Objects);

public sealed record LevelSummaryDto(
    string Id,
    string Name,
    string Author,
    int Difficulty,
    double Length,
    string Theme,
    bool IsPublished,
    DateTimeOffset UpdatedAtUtc);

/// <summary>A line of the ranking of a course.</summary>
public sealed record ScoreDto(string PlayerName, int Attempts, int Percentage);

/// <summary>Only what the server cannot know. It works out the result by itself, by playing the jumps again.</summary>
/// <param name="PlayerName">Name shown in the ranking.</param>
/// <param name="LevelId">Course of the run.</param>
/// <param name="Attempts">Tries on this course, this one included.</param>
/// <param name="Jumps">Steps at which the cube jumped, in order.</param>
public sealed record SubmitScoreRequestDto(
    [Required, StringLength(Contracts.PlayerName.MaxLength)] string PlayerName,
    [Required, StringLength(GameId.MaxLength), RegularExpression(GameId.Pattern)] string LevelId,
    [Range(1, 10000)] int Attempts,
    [Required, MaxLength(ReplayRequestDto.MaxJumps)] IReadOnlyList<int> Jumps);

public sealed record ReplayRequestDto(
    [Required, StringLength(GameId.MaxLength), RegularExpression(GameId.Pattern)] string LevelId,
    [Required, MaxLength(ReplayRequestDto.MaxJumps)] IReadOnlyList<int> Jumps)
{
    /// <summary>Far more than the longest course allows.</summary>
    public const int MaxJumps = 500;
}

public sealed record ReplayDto(int Percentage, bool Finished, int Steps, double X, double Y, double Milliseconds);

/// <summary>A player of one of the two games: what their browser says, checked by the hub, then sent to the others.</summary>
public sealed record PlayerPresenceDto(
    string ConnectionId,
    string PlayerName,
    string LevelId,
    double X,
    double Y,
    double Rotation,
    bool IsAlive,
    bool IsPaused,
    bool IsLevelComplete,
    int Progress,
    int Attempts,
    string Color);

public sealed record LevelPresenceDto(string LevelId, int PlayerCount);
