using Microsoft.AspNetCore.SignalR;
using MudBlazorWebAppJeremyEtu.Application.Presence;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Hubs;

public sealed class ImmersiveGameHub(PlayerPresenceRegistry presence, TimeProvider time) : Hub
{
    public async Task JoinLevel(string levelId, string playerName, string color)
    {
        levelId = PresenceRules.NormalizeLevelId(levelId);
        var connectionId = Context.ConnectionId;
        var presenceRecord = PresenceRules.NewPresence(connectionId, levelId, playerName, color, time.GetUtcNow());
        var joined = presence.Join(connectionId, presenceRecord);

        if (joined.PreviousLevelId is { } previousLevelId)
        {
            await Groups.RemoveFromGroupAsync(connectionId, GroupName(previousLevelId));
            await Clients.Group(GroupName(previousLevelId)).SendAsync("ReceivePlayerLeft", connectionId);
        }

        await Groups.AddToGroupAsync(connectionId, GroupName(levelId));
        await Clients.Caller.SendAsync("ReceivePlayers", joined.OtherPlayers);
        await Clients.OthersInGroup(GroupName(levelId)).SendAsync("ReceivePlayerJoined", presenceRecord);
        await BroadcastLevelPresence();
    }

    public async Task UpdatePlayer(PlayerPresenceDto player)
    {
        var connectionId = Context.ConnectionId;
        var levelId = PresenceRules.NormalizeLevelId(player.LevelId);
        if (presence.LevelOf(connectionId) != levelId)
        {
            await JoinLevel(levelId, player.PlayerName, player.Color);
        }

        var previous = presence.Find(connectionId);
        var updated = player with
        {
            ConnectionId = connectionId,
            PlayerName = PresenceRules.NormalizePlayerName(player.PlayerName),
            LevelId = levelId,
            Mode = string.IsNullOrWhiteSpace(player.Mode) ? "play" : player.Mode,
            Progress = Math.Clamp(player.Progress, 0, 100),
            Attempts = Math.Max(0, player.Attempts),
            Color = PresenceRules.NormalizeColor(player.Color),
            UpdatedAtUtc = time.GetUtcNow()
        };

        presence.Update(connectionId, updated);
        await Clients.OthersInGroup(GroupName(levelId)).SendAsync("ReceivePlayerUpdated", updated);
        if (PresenceRules.AffectsCount(previous) != PresenceRules.AffectsCount(updated) || previous?.LevelId != updated.LevelId)
        {
            await BroadcastLevelPresence();
        }
    }

    public Task RequestLevelPresence() => Clients.Caller.SendAsync("ReceiveLevelPresence", presence.LevelPresence());

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var removal = presence.Remove(Context.ConnectionId);
        if (removal.LevelId is { } levelId)
        {
            await Clients.Group(GroupName(levelId)).SendAsync("ReceivePlayerLeft", Context.ConnectionId);
        }

        if (PresenceRules.AffectsCount(removal.Player))
        {
            await BroadcastLevelPresence();
        }

        await base.OnDisconnectedAsync(exception);
    }

    private Task BroadcastLevelPresence() => Clients.All.SendAsync("ReceiveLevelPresence", presence.LevelPresence());

    private static string GroupName(string levelId) => $"level:{levelId}";
}
