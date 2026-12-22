using System.Text.RegularExpressions;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Presence;

internal static partial class PresenceRules
{
    public static string NormalizeLevelId(string levelId)
    {
        var trimmed = levelId?.Trim();
        return GameId.IsValid(trimmed) ? trimmed! : "unknown";
    }

    public static string NormalizeMode(string mode) =>
        string.Equals(mode?.Trim(), "editor", StringComparison.OrdinalIgnoreCase) ? "editor" : "play";

    public static string NormalizePlayerName(string playerName)
    {
        playerName = string.IsNullOrWhiteSpace(playerName) ? "Invité" : playerName.Trim();
        return playerName.Length <= 32 ? playerName : playerName[..32];
    }

    /// <summary>Keeps #rgb and #rrggbb only: the colour of a player ends up in the style attributes of every other one.</summary>
    public static string NormalizeColor(string color) =>
        color?.Trim() is { } trimmed && ColorPattern().IsMatch(trimmed) ? trimmed : "#22d3ee";

    public static bool AffectsCount(PlayerPresenceDto? player) =>
        player is { IsAlive: true, IsLevelComplete: false } && !string.Equals(player.Mode, "editor", StringComparison.OrdinalIgnoreCase);

    public static PlayerPresenceDto NewPresence(string connectionId, string levelId, string playerName, string color, DateTimeOffset now) =>
        new(connectionId, NormalizePlayerName(playerName), levelId, 0, 0, 0, true, false, false, "play", 0, 0, NormalizeColor(color), now);

    [GeneratedRegex(@"^#(?:[0-9a-fA-F]{3}){1,2}\z", RegexOptions.CultureInvariant, matchTimeoutMilliseconds: 100)]
    private static partial Regex ColorPattern();
}
