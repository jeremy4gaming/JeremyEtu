using System.ComponentModel.DataAnnotations;

namespace MudBlazorWebAppJeremyEtu.Contracts;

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

public enum PortalType
{
    None,
    GravityFlip,
    Speed,
    Mode,
    Size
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
    float X,
    float Y,
    float Width,
    float Height,
    float Rotation,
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

public sealed record ProfileDto(
    string Id,
    string DisplayName,
    string? Bio,
    int TotalStars,
    int RankedScores,
    DateTimeOffset JoinedAtUtc);

public sealed record ScoreDto(
    string Id,
    string PlayerId,
    string PlayerName,
    string LevelId,
    string LevelName,
    int Attempts,
    int Accuracy,
    int Percentage,
    int Stars,
    DateTimeOffset CompletedAtUtc,
    bool IsVerified);

public sealed record AuthRequestDto(
    [Required, StringLength(32)] string UserName,
    [Required, StringLength(256)] string Password);

public sealed record AuthResponseDto(string Token, ProfileDto Profile);

public sealed record UpsertProfileRequestDto(
    [Required, StringLength(32)] string DisplayName,
    [StringLength(2048)] string? Bio);

public sealed record SubmitScoreRequestDto(
    [Required, StringLength(64)] string PlayerId,
    [Required, StringLength(32)] string PlayerName,
    [Required, StringLength(GameId.MaxLength), RegularExpression(GameId.Pattern)] string LevelId,
    [Required, StringLength(128)] string LevelName,
    [Range(0, 10000)] int Attempts,
    [Range(0, 100)] int Accuracy,
    [Range(0, 100)] int Percentage,
    [Range(0, 10)] int Stars);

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
    string Mode,
    int Progress,
    int Attempts,
    string Color,
    DateTimeOffset UpdatedAtUtc);

public sealed record LevelPresenceDto(string LevelId, int PlayerCount);
