using System.Text.Json;
using System.Text.Json.Serialization;
using MudBlazorWebAppJeremyEtu.Client.Interop;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.ImmersiveScreens.Models;

/// <summary>
/// Metadata generated at compile time: sent several times per second by the engine, the state is read without
/// reflection and survives the trimming of the WebAssembly client.
/// </summary>
[JsonSourceGenerationOptions(JsonSerializerDefaults.Web, GenerationMode = JsonSourceGenerationMode.Metadata)]
[JsonSerializable(typeof(GameState))]
[JsonSerializable(typeof(GameSettings))]
internal sealed partial class ImmersiveJsonContext : JsonSerializerContext;

/// <summary>Everything the page shows, sent by <c>entries/immersive/sync.ts</c>.</summary>
public sealed record GameState
{
    public HudState Hud { get; set; } = new();

    public IReadOnlyList<GameLevel> Levels { get; set; } = [];

    public IReadOnlyList<ScoreEntry> Leaderboard { get; set; } = [];

    public IReadOnlyList<OnlinePlayer> OnlinePlayers { get; set; } = [];

    /// <summary>Number of players by level.</summary>
    public IReadOnlyDictionary<string, int> LevelPresence { get; set; } = new Dictionary<string, int>(StringComparer.Ordinal);

    public PlayerIdentity? Profile { get; set; }

    public Economy? Economy { get; set; }

    public int PlayersOn(string levelId) =>
        Math.Max(0, LevelPresence.FirstOrDefault(entry => string.Equals(entry.Key, levelId, StringComparison.OrdinalIgnoreCase)).Value);
}

public sealed record HudState
{
    public string LevelId { get; set; } = "";

    public string LevelName { get; set; } = "Sélection en cours";

    public int Progress { get; set; }

    public int Attempts { get; set; }

    public bool IsPaused { get; set; }

    public bool IsGameOver { get; set; }

    public bool IsLevelComplete { get; set; }
}

public sealed record GameLevel
{
    public string Id { get; set; } = "";

    public string Name { get; set; } = "";

    public int Difficulty { get; set; }
}

public sealed record ScoreEntry
{
    public string PlayerName { get; set; } = "";

    public string LevelName { get; set; } = "";

    public int Percentage { get; set; }
}

public sealed record OnlinePlayer
{
    private const string PlayMode = "play";

    public string PlayerName { get; set; } = "Invité";

    public string Color { get; set; } = Economy.DefaultColor;

    public string Mode { get; set; } = PlayMode;

    public int Progress { get; set; }

    public int Attempts { get; set; }

    public bool IsAlive { get; set; } = true;

    public bool IsPaused { get; set; }

    public bool IsLevelComplete { get; set; }

    public bool IsLocal { get; set; }

    [JsonIgnore]
    public bool IsRacing => Mode == PlayMode && (IsAlive || IsLevelComplete);

    [JsonIgnore]
    public bool IsActiveRival => this is { IsLocal: false, IsAlive: true, IsPaused: false, IsLevelComplete: false };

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

public sealed record PlayerIdentity
{
    public string DisplayName { get; set; } = "";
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

/// <summary>Settings stored by <c>entries/immersive/settings.ts</c>. Volumes go from 0 to 100.</summary>
public sealed record GameSettings
{
    public bool SoundEnabled { get; set; } = true;

    public int MusicVolume { get; set; } = 62;

    public int SfxVolume { get; set; } = 82;

    public RenderQuality Quality { get; set; }

    public bool ReducedEffects { get; set; }

    public bool IsFullscreen { get; set; }
}
