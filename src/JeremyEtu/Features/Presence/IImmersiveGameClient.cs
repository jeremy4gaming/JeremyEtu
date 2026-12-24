using JeremyEtu.Contracts;

namespace JeremyEtu.Features.Presence;

/// <summary>
/// Messages the hub sends to browsers: <c>PresenceMessages</c> in <c>Scripts/shared/presence-hub.ts</c>, name for name.
/// Arrays, because <c>GameJsonContext</c> only knows the concrete types it lists.
/// Public because SignalR implements it from a dynamic assembly.
/// </summary>
public interface IImmersiveGameClient
{
    Task ReceivePlayers(PlayerPresenceDto[] players);
    Task ReceivePlayerJoined(PlayerPresenceDto player);
    Task ReceivePlayerUpdated(PlayerPresenceDto player);
    Task ReceivePlayerLeft(string connectionId);
    Task ReceiveLevelPresence(LevelPresenceDto[] presence);
}
