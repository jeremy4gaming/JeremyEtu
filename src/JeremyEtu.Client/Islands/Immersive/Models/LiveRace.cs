namespace JeremyEtu.Client.Islands.Immersive.Models;

/// <summary>The players on the current level and the robots that fill an empty race, ranked once per state received.</summary>
public sealed class LiveRace
{
    internal LiveRace(IReadOnlyList<OnlinePlayer> players, IReadOnlyList<OnlinePlayer>? robots = null)
    {
        Runners =
        [
            .. players.Concat(robots ?? []).Where(player => player.IsRacing)
                .OrderByDescending(player => player.Progress).ThenBy(player => player.IsRobot).ThenBy(player => player.Attempts)
        ];
        Rivals = [.. Runners.Where(player => player.IsActiveRival)];
        // A player who is out of the race is last.
        Position = Runners.TakeWhile(player => !player.IsLocal).Count() is var ahead && ahead < Runners.Count ? ahead + 1 : Runners.Count;
    }

    /// <summary>The other players currently running.</summary>
    public IReadOnlyList<OnlinePlayer> Rivals { get; }

    public IReadOnlyList<OnlinePlayer> Runners { get; }

    /// <summary>Rank of the local player, from 1.</summary>
    public int Position { get; }
}
