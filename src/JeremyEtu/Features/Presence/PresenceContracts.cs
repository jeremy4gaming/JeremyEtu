namespace JeremyEtu.Features.Presence;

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
