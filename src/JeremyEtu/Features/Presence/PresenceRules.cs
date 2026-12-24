using System.Text.RegularExpressions;
using JeremyEtu.Contracts;

namespace JeremyEtu.Features.Presence;

internal static partial class PresenceRules
{
    public static string NormalizeLevelId(string levelId)
    {
        var trimmed = levelId?.Trim();
        return GameId.IsValid(trimmed) ? trimmed! : "unknown";
    }

    /// <summary>Keeps #rgb and #rrggbb only: the colour of a player ends up in the style attributes of every other one.</summary>
    public static string NormalizeColor(string color) =>
        color?.Trim() is { } trimmed && ColorPattern().IsMatch(trimmed) ? trimmed : "#22d3ee";

    /// <summary>JSON reads 1e999 as infinity but cannot write it back: one such position would cut off everyone it is sent to.</summary>
    public static double NormalizePosition(double value) => double.IsFinite(value) ? value : 0;

    public static bool AffectsCount(PlayerPresenceDto? player) => player is { IsAlive: true, IsLevelComplete: false };

    public static PlayerPresenceDto NewPresence(string connectionId, string levelId, string playerName, string color) =>
        new(connectionId, PlayerName.Normalize(playerName), levelId, 0, 0, 0, true, false, false, 0, 0, NormalizeColor(color));

    [GeneratedRegex(@"^#(?:[0-9a-fA-F]{3}){1,2}\z", RegexOptions.CultureInvariant, matchTimeoutMilliseconds: 100)]
    private static partial Regex ColorPattern();
}
