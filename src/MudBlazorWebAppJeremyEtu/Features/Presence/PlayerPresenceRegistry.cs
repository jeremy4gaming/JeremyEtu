using System.Collections.Concurrent;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Presence;

internal sealed record PresenceJoin(string? PreviousLevelId, PlayerPresenceDto[] OtherPlayers);

/// <summary>Players connected to the hub, by connection.</summary>
internal sealed class PlayerPresenceRegistry
{
    private readonly ConcurrentDictionary<string, PlayerPresenceDto> _players = new(StringComparer.Ordinal);

    public PlayerPresenceDto? Find(string connectionId) => _players.GetValueOrDefault(connectionId);

    public PresenceJoin Join(PlayerPresenceDto presence)
    {
        var previousLevelId = Find(presence.ConnectionId)?.LevelId;
        _players[presence.ConnectionId] = presence;
        return new PresenceJoin(
            previousLevelId == presence.LevelId ? null : previousLevelId,
            [.. _players.Values.Where(player => player.LevelId == presence.LevelId && player.ConnectionId != presence.ConnectionId)]);
    }

    public void Update(PlayerPresenceDto presence) => _players[presence.ConnectionId] = presence;

    public PlayerPresenceDto? Remove(string connectionId) => _players.TryRemove(connectionId, out var player) ? player : null;

    public LevelPresenceDto[] LevelPresence() => [.. _players.Values
        .Where(PresenceRules.AffectsCount)
        .GroupBy(player => player.LevelId, StringComparer.Ordinal)
        .Select(group => new LevelPresenceDto(group.Key, group.Count()))];
}
