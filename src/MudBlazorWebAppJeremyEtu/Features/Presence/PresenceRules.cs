using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Presence;

internal static class PresenceRules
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
        playerName = string.IsNullOrWhiteSpace(playerName) ? "Invite" : playerName.Trim();
        return playerName.Length <= 32 ? playerName : playerName[..32];
    }

    public static string NormalizeColor(string color)
    {
        if (string.IsNullOrWhiteSpace(color) || color.Length > 16)
        {
            return "#22d3ee";
        }

        return color.Trim();
    }

    public static bool AffectsCount(PlayerPresenceDto? player) =>
        player is { IsAlive: true, IsLevelComplete: false } && !string.Equals(player.Mode, "editor", StringComparison.OrdinalIgnoreCase);

    public static PlayerPresenceDto NewPresence(string connectionId, string levelId, string playerName, string color, DateTimeOffset now) =>
        new(connectionId, NormalizePlayerName(playerName), levelId, 0, 0, 0, true, false, false, "play", 0, 0, NormalizeColor(color), now);
}
