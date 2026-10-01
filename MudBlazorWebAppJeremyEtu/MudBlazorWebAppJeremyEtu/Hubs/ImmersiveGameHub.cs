using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Hubs;

public sealed class ImmersiveGameHub : Hub
{
    private static readonly ConcurrentDictionary<string, PlayerPresenceDto> Players = new();
    private static readonly ConcurrentDictionary<string, string> ConnectionLevels = new();

    public async Task JoinLevel(string levelId, string playerName, string color)
    {
        levelId = NormalizeLevelId(levelId);
        playerName = NormalizePlayerName(playerName);
        color = NormalizeColor(color);

        if (ConnectionLevels.TryGetValue(Context.ConnectionId, out var previousLevelId) && previousLevelId != levelId)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, GroupName(previousLevelId));
            await Clients.Group(GroupName(previousLevelId)).SendAsync("ReceivePlayerLeft", Context.ConnectionId);
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(levelId));
        ConnectionLevels[Context.ConnectionId] = levelId;

        var presence = new PlayerPresenceDto(
            Context.ConnectionId,
            playerName,
            levelId,
            0,
            0,
            0,
            true,
            false,
            false,
            "play",
            0,
            0,
            color,
            DateTimeOffset.UtcNow);

        Players[Context.ConnectionId] = presence;

        var currentPlayers = Players.Values
            .Where(player => player.LevelId == levelId && player.ConnectionId != Context.ConnectionId)
            .ToArray();

        await Clients.Caller.SendAsync("ReceivePlayers", currentPlayers);
        await Clients.OthersInGroup(GroupName(levelId)).SendAsync("ReceivePlayerJoined", presence);
        await BroadcastLevelPresence();
    }

    public async Task UpdatePlayer(PlayerPresenceDto player)
    {
        var levelId = NormalizeLevelId(player.LevelId);
        if (!ConnectionLevels.TryGetValue(Context.ConnectionId, out var currentLevelId) || currentLevelId != levelId)
        {
            await JoinLevel(levelId, player.PlayerName, player.Color);
        }

        Players.TryGetValue(Context.ConnectionId, out var previousPresence);
        var presence = player with
        {
            ConnectionId = Context.ConnectionId,
            PlayerName = NormalizePlayerName(player.PlayerName),
            LevelId = levelId,
            Mode = string.IsNullOrWhiteSpace(player.Mode) ? "play" : player.Mode,
            Progress = Math.Clamp(player.Progress, 0, 100),
            Attempts = Math.Max(0, player.Attempts),
            Color = NormalizeColor(player.Color),
            UpdatedAtUtc = DateTimeOffset.UtcNow
        };

        Players[Context.ConnectionId] = presence;
        await Clients.OthersInGroup(GroupName(levelId)).SendAsync("ReceivePlayerUpdated", presence);
        if (PresenceAffectsCount(previousPresence) != PresenceAffectsCount(presence) || previousPresence?.LevelId != presence.LevelId)
        {
            await BroadcastLevelPresence();
        }
    }

    public Task RequestLevelPresence() => Clients.Caller.SendAsync("ReceiveLevelPresence", GetLevelPresence());

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var affectedPresence = Players.TryRemove(Context.ConnectionId, out var removedPresence) ? removedPresence : null;
        if (ConnectionLevels.TryRemove(Context.ConnectionId, out var levelId))
        {
            await Clients.Group(GroupName(levelId)).SendAsync("ReceivePlayerLeft", Context.ConnectionId);
        }

        if (PresenceAffectsCount(affectedPresence))
        {
            await BroadcastLevelPresence();
        }

        await base.OnDisconnectedAsync(exception);
    }

    private Task BroadcastLevelPresence() => Clients.All.SendAsync("ReceiveLevelPresence", GetLevelPresence());

    private static LevelPresenceDto[] GetLevelPresence() => Players.Values
        .Where(PresenceAffectsCount)
        .GroupBy(player => player.LevelId)
        .Select(group => new LevelPresenceDto(group.Key, group.Count()))
        .ToArray();

    private static bool PresenceAffectsCount(PlayerPresenceDto? player) =>
        player is { IsAlive: true, IsLevelComplete: false } && !string.Equals(player.Mode, "editor", StringComparison.OrdinalIgnoreCase);

    private static string GroupName(string levelId) => $"level:{levelId}";

    private static string NormalizeLevelId(string levelId) => string.IsNullOrWhiteSpace(levelId) ? "unknown" : levelId.Trim();

    private static string NormalizePlayerName(string playerName)
    {
        playerName = string.IsNullOrWhiteSpace(playerName) ? "Invite" : playerName.Trim();
        return playerName.Length <= 32 ? playerName : playerName[..32];
    }

    private static string NormalizeColor(string color)
    {
        if (string.IsNullOrWhiteSpace(color) || color.Length > 16)
        {
            return "#22d3ee";
        }

        return color.Trim();
    }
}
