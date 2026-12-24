namespace JeremyEtu.Features.Immersive;

internal enum GameObjectType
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

internal sealed record LevelMetadata(
    string Id,
    string Name,
    string Author,
    string Version,
    int Difficulty,
    double Length,
    string Theme,
    bool IsPublished,
    DateTimeOffset UpdatedAtUtc);

internal sealed record LevelObjectDto(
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

internal sealed record LevelDto(
    LevelMetadata Metadata,
    IReadOnlyList<LevelObjectDto> Objects);

internal sealed record LevelSummaryDto(
    string Id,
    string Name,
    string Author,
    int Difficulty,
    double Length,
    string Theme,
    bool IsPublished,
    DateTimeOffset UpdatedAtUtc);
