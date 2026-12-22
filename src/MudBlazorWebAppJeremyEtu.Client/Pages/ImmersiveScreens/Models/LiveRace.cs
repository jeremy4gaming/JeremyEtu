namespace MudBlazorWebAppJeremyEtu.Client.Pages.ImmersiveScreens.Models;

/// <summary>The players on the current level, ranked once per state received.</summary>
public sealed class LiveRace
{
    internal LiveRace(IReadOnlyList<OnlinePlayer> players)
    {
        Rivals = [.. players.Where(player => player.IsActiveRival)];
        Runners = [.. players.Where(player => player.IsRacing).OrderByDescending(player => player.Progress).ThenBy(player => player.Attempts)];
        // A player who is out of the race is last.
        Position = Runners.TakeWhile(player => !player.IsLocal).Count() is var ahead && ahead < Runners.Count ? ahead + 1 : Runners.Count;
    }

    /// <summary>The other players currently running.</summary>
    public IReadOnlyList<OnlinePlayer> Rivals { get; }

    public IReadOnlyList<OnlinePlayer> Runners { get; }

    /// <summary>Rank of the local player, from 1.</summary>
    public int Position { get; }
}
