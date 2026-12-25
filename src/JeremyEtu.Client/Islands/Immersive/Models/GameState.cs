using System.Text.Json;
using System.Text.Json.Serialization;
using JeremyEtu.Client.Interop;

namespace JeremyEtu.Client.Islands.Immersive.Models;

/// <summary>
/// Metadata generated at compile time: sent several times per second by the engine, the state is read without
/// reflection and survives the trimming of the WebAssembly client.
/// </summary>
[JsonSourceGenerationOptions(JsonSerializerDefaults.Web, GenerationMode = JsonSourceGenerationMode.Metadata)]
[JsonSerializable(typeof(GameState))]
[JsonSerializable(typeof(GameSettings))]
internal sealed partial class ImmersiveJsonContext : JsonSerializerContext;

/// <summary>Everything the page shows, sent by <c>Scripts/immersive/runtime/sync.ts</c>.</summary>
public sealed record GameState
{
    public HudState Hud { get; set; } = new();

    public IReadOnlyList<GameLevel> Levels { get; set; } = [];

    public IReadOnlyList<ScoreEntry> Leaderboard { get; set; } = [];

    public IReadOnlyList<OnlinePlayer> OnlinePlayers { get; set; } = [];

    /// <summary>Opponents played by the engine; empty when another player was running at the start of the attempt.</summary>
    public IReadOnlyList<OnlinePlayer> Robots { get; set; } = [];

    /// <summary>What is missing: "course" (not downloaded) or "multiplayer" (server unreachable); null when all is well.</summary>
    public string? Notice { get; set; }

    /// <summary>Number of players by level.</summary>
    public IReadOnlyDictionary<string, int> LevelPresence { get; set; } = new Dictionary<string, int>(StringComparer.Ordinal);

    /// <summary>Empty until the player chooses one.</summary>
    public string PlayerName { get; set; } = "";

    public Economy? Economy { get; set; }

    /// <summary>The other players on a level: the player is counted by the server on the level they have selected.</summary>
    public int OthersOn(string levelId)
    {
        var players = LevelPresence.FirstOrDefault(entry => string.Equals(entry.Key, levelId, StringComparison.OrdinalIgnoreCase)).Value;
        return Math.Max(0, string.Equals(levelId, Hud.LevelId, StringComparison.OrdinalIgnoreCase) ? players - 1 : players);
    }
}

public sealed record HudState
{
    public string LevelId { get; set; } = "";

    public string LevelName { get; set; } = "Sélection en cours";

    public int Progress { get; set; }

    public int Attempts { get; set; }

    /// <summary>What the player rides, or will ride after the next portal.</summary>
    public Vehicle Vehicle { get; set; }

    public bool IsPaused { get; set; }

    public bool IsGameOver { get; set; }

    public bool IsLevelComplete { get; set; }
}

/// <summary>What the button drives: the <c>Mode</c> of <c>Scripts/immersive/gameplay.ts</c>.</summary>
[JsonConverter(typeof(WireEnumConverter<Vehicle>))]
public enum Vehicle
{
    Cube,
    Ship,
    Ball,
    Dart
}

public sealed record GameLevel
{
    public string Id { get; set; } = "";

    public string Name { get; set; } = "";

    /// <summary>From 1 to 10.</summary>
    public int Difficulty { get; set; }

    /// <summary>Best progress of the player, from 0 to 100.</summary>
    public int Best { get; set; }

    /// <summary>Big coins already found.</summary>
    public int Coins { get; set; }

    /// <summary>Lit dots of the difficulty meter, from 1 to 5.</summary>
    [JsonIgnore]
    public int Dots => Math.Clamp((Difficulty + 1) / 2, 1, 5);
}

internal static class Tries
{
    public static string Count(int attempts) => attempts > 1 ? $"{attempts} essais" : $"{attempts} essai";
}

/// <summary>A line of the ranking of the course.</summary>
public sealed record ScoreEntry
{
    public string PlayerName { get; set; } = "";

    public int Attempts { get; set; }

    public int Percentage { get; set; }
}

public sealed record OnlinePlayer
{
    public string PlayerName { get; set; } = "Invité";

    public string Color { get; set; } = Economy.DefaultColor;

    public int Progress { get; set; }

    public int Attempts { get; set; }

    public bool IsAlive { get; set; } = true;

    public bool IsPaused { get; set; }

    public bool IsLevelComplete { get; set; }

    public bool IsLocal { get; set; }

    public bool IsRobot { get; set; }

    [JsonIgnore]
    public bool IsRacing => IsAlive || IsLevelComplete;

    [JsonIgnore]
    public bool IsActiveRival => this is { IsLocal: false, IsRobot: false, IsAlive: true, IsPaused: false, IsLevelComplete: false };

    [JsonIgnore]
    public string DisplayName => IsLocal ? $"{PlayerName} (toi)" : PlayerName;

    [JsonIgnore]
    public string Status => this switch
    {
        { IsLevelComplete: true } => "Niveau terminé",
        { IsAlive: false } => "Éliminé",
        { IsPaused: true } => "En pause",
        _ => "En jeu"
    };
}

/// <summary>Big coins and the cube colours they buy.</summary>
public sealed record Economy
{
    internal const string DefaultColor = "#22d3ee";

    /// <summary>Before the engine answers: the free colour only.</summary>
    public static Economy Default { get; } = new() { Shop = [new() { Owned = true, Selected = true, Affordable = true }] };

    public int Balance { get; set; }

    public int CurrentLevelBigCoins { get; set; }

    public int MaxBigCoinsPerLevel { get; set; } = 3;

    public IReadOnlyList<ShopColor> Shop { get; set; } = [];
}

public sealed record ShopColor
{
    public string Color { get; set; } = Economy.DefaultColor;

    public string Name { get; set; } = "Cyan";

    public int Price { get; set; }

    public bool Owned { get; set; }

    public bool Selected { get; set; }

    public bool Affordable { get; set; }
}

[JsonConverter(typeof(WireEnumConverter<RenderQuality>))]
public enum RenderQuality
{
    Balanced,
    Performance,
    High
}

/// <summary>Settings stored by <c>Scripts/immersive/runtime/settings.ts</c>. Volumes go from 0 to 100.</summary>
public sealed record GameSettings
{
    public bool SoundEnabled { get; set; } = true;

    public int MusicVolume { get; set; } = 62;

    public int SfxVolume { get; set; } = 82;

    public RenderQuality Quality { get; set; }

    public bool ReducedEffects { get; set; }

    public bool IsFullscreen { get; set; }
}
