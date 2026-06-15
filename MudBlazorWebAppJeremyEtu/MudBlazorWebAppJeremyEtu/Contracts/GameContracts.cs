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

public sealed record AuthRequestDto(string UserName, string Password);
public sealed record AuthResponseDto(string Token, ProfileDto Profile);
public sealed record CreateLevelRequestDto(string Name, string Theme, int Difficulty, bool IsPublished, LevelDto Level);
public sealed record UpsertProfileRequestDto(string DisplayName, string? Bio);
public sealed record SubmitScoreRequestDto(string PlayerId, string PlayerName, string LevelId, string LevelName, int Attempts, int Accuracy, int Percentage, int Stars);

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
