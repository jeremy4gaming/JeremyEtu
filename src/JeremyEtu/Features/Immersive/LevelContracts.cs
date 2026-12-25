using System.Text.Json.Serialization;

namespace JeremyEtu.Features.Immersive;

internal enum GameObjectType
{
    Block,
    Spike,
    Saw,
    Pad,
    Ring,
    SpeedPortal,
    SizePortal,
    GravityPortal,
    Coin,
    BigCoin,
    Sign,
    Gem
}

/// <summary>An object of a course, in units of the game.</summary>
/// <param name="Type">What it is.</param>
/// <param name="X">Its left side.</param>
/// <param name="Y">Its underside.</param>
/// <param name="Width">From left to right.</param>
/// <param name="Height">From bottom to top.</param>
/// <param name="Color">In hexadecimal.</param>
/// <param name="Value">Speed that a pad or a ring throws at, speed or size that a portal gives, number of a big coin.</param>
internal sealed record LevelObjectDto(
    GameObjectType Type,
    double X,
    double Y,
    double Width,
    double Height,
    string Color,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Value = null)
{
    /// <summary>False when the object says too little, or too much: it could not be played.</summary>
    [JsonIgnore]
    public bool IsComplete => Value is not null == Type is
        GameObjectType.Pad or GameObjectType.Ring or GameObjectType.SpeedPortal or GameObjectType.SizePortal or GameObjectType.BigCoin;
}

/// <summary>A course, as its file has it and as the API sends it.</summary>
internal sealed record LevelDto(
    string Id,
    string Name,
    int Difficulty,
    double Length,
    string Theme,
    IReadOnlyList<LevelObjectDto> Objects);

internal sealed record LevelSummaryDto(string Id, string Name, int Difficulty);
