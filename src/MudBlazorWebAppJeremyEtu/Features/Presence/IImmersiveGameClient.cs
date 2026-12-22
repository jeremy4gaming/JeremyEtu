using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Presence;

/// <summary>
/// Messages the hub sends to browsers. Method names are the wire contract listened to by
/// <c>Scripts/immersive/realtime.ts</c> and <c>Scripts/journey/runtime/Network.ts</c>.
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
