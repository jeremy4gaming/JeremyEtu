using JeremyEtu.Contracts;
using Microsoft.AspNetCore.SignalR;

namespace JeremyEtu.Features.Presence;

internal sealed class ImmersiveGameHub(PlayerPresenceRegistry presence) : Hub<IImmersiveGameClient>
{
    public async Task JoinLevel(string levelId, string playerName, string color)
    {
        levelId = PresenceRules.NormalizeLevelId(levelId);
        var connectionId = Context.ConnectionId;
        var presenceRecord = PresenceRules.NewPresence(connectionId, levelId, playerName, color);
        var joined = presence.Join(presenceRecord);

        if (joined.PreviousLevelId is { } previousLevelId)
        {
            await Groups.RemoveFromGroupAsync(connectionId, GroupName(previousLevelId)).ConfigureAwait(false);
            await Clients.Group(GroupName(previousLevelId)).ReceivePlayerLeft(connectionId).ConfigureAwait(false);
        }

        await Groups.AddToGroupAsync(connectionId, GroupName(levelId)).ConfigureAwait(false);
        await Clients.Caller.ReceivePlayers(joined.OtherPlayers).ConfigureAwait(false);
        await Clients.OthersInGroup(GroupName(levelId)).ReceivePlayerJoined(presenceRecord).ConfigureAwait(false);
        await BroadcastLevelPresence().ConfigureAwait(false);
    }

    public async Task UpdatePlayer(PlayerPresenceDto player)
    {
        var connectionId = Context.ConnectionId;
        var levelId = PresenceRules.NormalizeLevelId(player.LevelId);
        if (presence.Find(connectionId)?.LevelId != levelId)
        {
            await JoinLevel(levelId, player.PlayerName, player.Color).ConfigureAwait(false);
        }

        var previous = presence.Find(connectionId);
        var updated = player with
        {
            ConnectionId = connectionId,
            PlayerName = Contracts.PlayerName.Normalize(player.PlayerName),
            LevelId = levelId,
            X = PresenceRules.NormalizePosition(player.X),
            Y = PresenceRules.NormalizePosition(player.Y),
            Rotation = PresenceRules.NormalizePosition(player.Rotation),
            Progress = Math.Clamp(player.Progress, 0, 100),
            Attempts = Math.Max(0, player.Attempts),
            Color = PresenceRules.NormalizeColor(player.Color)
        };

        presence.Update(updated);
        await Clients.OthersInGroup(GroupName(levelId)).ReceivePlayerUpdated(updated).ConfigureAwait(false);
        if (PresenceRules.AffectsCount(previous) != PresenceRules.AffectsCount(updated))
        {
            await BroadcastLevelPresence().ConfigureAwait(false);
        }
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var player = presence.Remove(Context.ConnectionId);
        if (player is not null)
        {
            await Clients.Group(GroupName(player.LevelId)).ReceivePlayerLeft(Context.ConnectionId).ConfigureAwait(false);
        }

        if (PresenceRules.AffectsCount(player))
        {
            await BroadcastLevelPresence().ConfigureAwait(false);
        }

        await base.OnDisconnectedAsync(exception).ConfigureAwait(false);
    }

    private Task BroadcastLevelPresence() => Clients.All.ReceiveLevelPresence(presence.LevelPresence());

    private static string GroupName(string levelId) => $"level:{levelId}";
}
