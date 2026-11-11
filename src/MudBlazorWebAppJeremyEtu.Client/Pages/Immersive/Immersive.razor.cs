using System.Text.Json;
using System.Text.Json.Serialization;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public sealed partial class Immersive
{
    // Metadata is generated at compile time: no reflection-based serializer and
    // no lost constructors/properties when the WebAssembly client is trimmed.
    [JsonSourceGenerationOptions(JsonSerializerDefaults.Web, GenerationMode = JsonSourceGenerationMode.Metadata)]
    [JsonSerializable(typeof(GameState))]
    [JsonSerializable(typeof(GameSettingsState))]
    internal partial class GameJsonContext : JsonSerializerContext { }

    internal sealed class GameState
    {
        [JsonPropertyName("hud")]
        public HudState Hud { get; set; } = new();

        [JsonPropertyName("levels")]
        public List<LevelListItem> Levels { get; set; } = [];

        [JsonPropertyName("leaderboard")]
        public List<ScoreState> Leaderboard { get; set; } = [];

        [JsonPropertyName("onlinePlayers")]
        public List<OnlinePlayerState> OnlinePlayers { get; set; } = [];

        [JsonPropertyName("levelPresence")]
        public Dictionary<string, int> LevelPresence { get; set; } = [with(StringComparer.Ordinal)];

        [JsonPropertyName("profile")]
        public ProfileState? Profile { get; set; }

        [JsonPropertyName("economy")]
        public EconomyState? Economy { get; set; }
    }

    internal sealed class GameSettingsState
    {
        [JsonPropertyName("soundEnabled")]
        public bool SoundEnabled { get; set; } = true;

        [JsonPropertyName("musicVolume")]
        public int MusicVolume { get; set; } = 62;

        [JsonPropertyName("sfxVolume")]
        public int SfxVolume { get; set; } = 82;

        [JsonPropertyName("quality")]
        public string Quality { get; set; } = "balanced";

        [JsonPropertyName("reducedEffects")]
        public bool ReducedEffects { get; set; }

        [JsonPropertyName("isFullscreen")]
        public bool IsFullscreen { get; set; }
    }

    internal sealed class EconomyState
    {
        [JsonPropertyName("totalBigCoins")]
        public int TotalBigCoins { get; set; }

        [JsonPropertyName("currentLevelBigCoins")]
        public int CurrentLevelBigCoins { get; set; }

        [JsonPropertyName("maxBigCoinsPerLevel")]
        public int MaxBigCoinsPerLevel { get; set; } = 3;

        [JsonPropertyName("balance")]
        public int Balance { get; set; }

        [JsonPropertyName("shop")]
        public List<ColorShopItem> Shop { get; set; } = [];
    }

    internal sealed class ColorShopItem
    {
        [JsonPropertyName("color")]
        public string Color { get; set; } = "#22d3ee";

        [JsonPropertyName("name")]
        public string Name { get; set; } = "Cyan";

        [JsonPropertyName("price")]
        public int Price { get; set; }

        [JsonPropertyName("owned")]
        public bool Owned { get; set; }

        [JsonPropertyName("selected")]
        public bool Selected { get; set; }

        [JsonPropertyName("affordable")]
        public bool Affordable { get; set; }
    }

    internal sealed class HudState
    {
        [JsonPropertyName("levelId")]
        public string LevelId { get; set; } = string.Empty;

        [JsonPropertyName("levelName")]
        public string LevelName { get; set; } = "Chargement";

        [JsonPropertyName("progress")]
        public int Progress { get; set; }

        [JsonPropertyName("attempts")]
        public int Attempts { get; set; }

        [JsonPropertyName("isPaused")]
        public bool IsPaused { get; set; }

        [JsonPropertyName("isGameOver")]
        public bool IsGameOver { get; set; }

        [JsonPropertyName("isLevelComplete")]
        public bool IsLevelComplete { get; set; }

        [JsonPropertyName("mode")]
        public string Mode { get; set; } = "play";

        [JsonPropertyName("message")]
        public string Message { get; set; } = "Initialisation du niveau...";
    }

    internal sealed class LevelListItem
    {
        [JsonPropertyName("id")]
        public string Id { get; set; } = string.Empty;

        [JsonPropertyName("name")]
        public string Name { get; set; } = string.Empty;

        [JsonPropertyName("difficulty")]
        public int Difficulty { get; set; }
    }

    private sealed record LevelCategory(string Key, string Label, int MinDifficulty, int MaxDifficulty);

    internal sealed class ScoreState
    {
        [JsonPropertyName("playerName")]
        public string PlayerName { get; set; } = string.Empty;

        [JsonPropertyName("levelName")]
        public string LevelName { get; set; } = string.Empty;

        [JsonPropertyName("percentage")]
        public int Percentage { get; set; }

        [JsonPropertyName("attempts")]
        public int Attempts { get; set; }
    }

    internal sealed class OnlinePlayerState
    {
        [JsonPropertyName("playerName")]
        public string PlayerName { get; set; } = "Invite";

        [JsonPropertyName("progress")]
        public int Progress { get; set; }

        [JsonPropertyName("attempts")]
        public int Attempts { get; set; }

        [JsonPropertyName("isAlive")]
        public bool IsAlive { get; set; } = true;

        [JsonPropertyName("isPaused")]
        public bool IsPaused { get; set; }

        [JsonPropertyName("isLevelComplete")]
        public bool IsLevelComplete { get; set; }

        [JsonPropertyName("mode")]
        public string Mode { get; set; } = "play";

        [JsonPropertyName("color")]
        public string Color { get; set; } = "#22d3ee";

        [JsonPropertyName("isLocal")]
        public bool IsLocal { get; set; }

        public string DisplayName => IsLocal ? $"{PlayerName} (toi)" : PlayerName;

        public string StatusLabel => IsLevelComplete
            ? "Niveau terminé"
            : !IsAlive
                ? "Éliminé"
                : IsPaused
                    ? "En pause"
                    : "En jeu";
    }

    internal sealed class ProfileState
    {
        [JsonPropertyName("displayName")]
        public string DisplayName { get; set; } = string.Empty;

        [JsonPropertyName("bio")]
        public string? Bio { get; set; }
    }
}
