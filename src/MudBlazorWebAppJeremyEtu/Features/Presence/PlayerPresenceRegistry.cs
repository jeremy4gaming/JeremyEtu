using System.Collections.Concurrent;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Presence;

internal sealed record PresenceJoin(string? PreviousLevelId, IReadOnlyList<PlayerPresenceDto> OtherPlayers);

internal sealed record PresenceRemoval(PlayerPresenceDto? Player, string? LevelId);

internal sealed class PlayerPresenceRegistry
{
    private readonly ConcurrentDictionary<string, PlayerPresenceDto> _players = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, string> _connectionLevels = new(StringComparer.Ordinal);

    public PlayerPresenceDto? Find(string connectionId) =>
        _players.TryGetValue(connectionId, out var player) ? player : null;

    public string? LevelOf(string connectionId) =>
        _connectionLevels.TryGetValue(connectionId, out var levelId) ? levelId : null;

    public PresenceJoin Join(string connectionId, PlayerPresenceDto presence)
    {
        string? previousLevelId = null;
        if (_connectionLevels.TryGetValue(connectionId, out var currentLevelId) && currentLevelId != presence.LevelId)
        {
            previousLevelId = currentLevelId;
        }

        _connectionLevels[connectionId] = presence.LevelId;
        _players[connectionId] = presence;

        var others = _players.Values
            .Where(player => player.LevelId == presence.LevelId && player.ConnectionId != connectionId)
            .ToArray();
        return new PresenceJoin(previousLevelId, others);
    }

    public PlayerPresenceDto? Update(string connectionId, PlayerPresenceDto presence)
    {
        var previous = Find(connectionId);
        _players[connectionId] = presence;
        return previous;
    }

    public PresenceRemoval Remove(string connectionId)
    {
        var player = _players.TryRemove(connectionId, out var removed) ? removed : null;
        var levelId = _connectionLevels.TryRemove(connectionId, out var removedLevelId) ? removedLevelId : null;
        return new PresenceRemoval(player, levelId);
    }

    public LevelPresenceDto[] LevelPresence() => [.. _players.Values
        .Where(PresenceRules.AffectsCount)
        .GroupBy(player => player.LevelId, StringComparer.Ordinal)
        .Select(group => new LevelPresenceDto(group.Key, group.Count()))];
}
