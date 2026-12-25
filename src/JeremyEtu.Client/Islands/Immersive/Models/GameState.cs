using System.Text.Json;
using System.Text.Json.Serialization;
using JeremyEtu.Client.Interop;

namespace JeremyEtu.Client.Islands.Immersive.Models;

/// <summary>Metadata generated at compile time: the state is read without reflection and survives the trimming of the WebAssembly client.</summary>
[JsonSourceGenerationOptions(JsonSerializerDefaults.Web, GenerationMode = JsonSourceGenerationMode.Metadata)]
[JsonSerializable(typeof(GameState))]
internal sealed partial class ImmersiveJsonContext : JsonSerializerContext;

/// <summary>Everything the page shows, sent by <c>Scripts/immersive/runtime/sync.ts</c>.</summary>
public sealed record GameState
{
    public RunState Run { get; set; } = new();

    /// <summary>From the easiest to the hardest.</summary>
    public IReadOnlyList<GameLevel> Levels { get; set; } = [];

    public IReadOnlyList<ScoreEntry> Leaderboard { get; set; } = [];

    /// <summary>Number of players by level.</summary>
    public IReadOnlyDictionary<string, int> LevelPresence { get; set; } = new Dictionary<string, int>(StringComparer.Ordinal);

    /// <summary>What is missing: "course" (not downloaded) or "multiplayer" (server unreachable); null when all is well.</summary>
    public string? Notice { get; set; }

    /// <summary>Empty until the player chooses one.</summary>
    public string PlayerName { get; set; } = "";

    public Economy Economy { get; set; } = new();

    public GameSettings Settings { get; set; } = new();

    /// <summary>Place of the chosen course in the list; the first one until the engine answers.</summary>
    [JsonIgnore]
    public int Chosen => Levels.Index().FirstOrDefault(entry => entry.Item.Id == Run.LevelId).Index;

    [JsonIgnore]
    public GameLevel? Level => Levels.ElementAtOrDefault(Chosen);

    /// <summary>Null after the last one.</summary>
    [JsonIgnore]
    public GameLevel? NextLevel => Levels.ElementAtOrDefault(Chosen + 1);

    /// <summary>The other players on a level: the server also counts the player, on the level that they have chosen.</summary>
    internal int OthersOn(GameLevel level)
    {
        var players = LevelPresence.FirstOrDefault(entry => string.Equals(entry.Key, level.Id, StringComparison.OrdinalIgnoreCase)).Value;
        return Math.Max(0, level.Id == Run.LevelId ? players - 1 : players);
    }
}

/// <summary>Where the game is: the <c>Phase</c> of <c>Scripts/immersive/state.ts</c>.</summary>
[JsonConverter(typeof(WireEnumConverter<Phase>))]
public enum Phase
{
    Lobby,
    Running,
    Paused,

    /// <summary>The next try starts by itself in a moment.</summary>
    Crashed,

    /// <summary>After a crash as well, but the player decides.</summary>
    Stopped,
    Finished
}

public sealed record RunState
{
    public string LevelId { get; set; } = "";

    public Phase Phase { get; set; }

    /// <summary>The player pressed Play before the end of the download.</summary>
    public bool IsStarting { get; set; }

    public int Progress { get; set; }

    public int Attempts { get; set; }

    /// <summary>This try went further than all the others.</summary>
    public bool IsRecord { get; set; }

    /// <summary>Rank at the finish, from 1.</summary>
    public int Place { get; set; } = 1;
}

public sealed record GameLevel
{
    public string Id { get; set; } = "";

    public string Name { get; set; } = "";

    /// <summary>From 1 to 10.</summary>
    public int Difficulty { get; set; }

    /// <summary>Best progress of the player, from 0 to 100.</summary>
    public int Best { get; set; }

    /// <summary>Big coins already found, out of three.</summary>
    public int Coins { get; set; }

    /// <summary>Six courses each.</summary>
    [JsonIgnore]
    public string Group => Difficulty switch
    {
        <= 3 => "Facile",
        <= 6 => "Moyen",
        _ => "Difficile"
    };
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

/// <summary>Big coins and the cube colours they buy.</summary>
public sealed record Economy
{
    public int Balance { get; set; }

    /// <summary>Until the engine answers: the free colour only.</summary>
    public IReadOnlyList<ShopColor> Shop { get; set; } = [new() { Owned = true, Selected = true }];

    [JsonIgnore]
    public string Color => Shop.FirstOrDefault(item => item.Selected)?.Color ?? new ShopColor().Color;
}

public sealed record ShopColor
{
    public string Color { get; set; } = "#22d3ee";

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
