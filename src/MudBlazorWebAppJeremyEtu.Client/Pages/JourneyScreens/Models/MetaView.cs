using System.Text.Json;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

/// <summary>Progression snapshot (<c>runtime/MetaBridge.ts</c>): profile, missions, landscapes and story.</summary>
public sealed class MetaView
{
    private readonly Dictionary<string, MetaBiome> _biomes = [with(StringComparer.Ordinal)];

    public MetaProfile? Profile { get; private init; }

    public IReadOnlyList<MetaMission> Missions { get; private init; } = [];

    public JourneyStory Story { get; private init; } = JourneyStory.Default;

    /// <summary>Libre medal thresholds.</summary>
    public IReadOnlyList<MedalScale> Medals { get; private init; } = [];

    /// <summary>New items in the collection.</summary>
    public int Unseen { get; private init; }

    public int AchievementsUnlocked { get; private init; }

    public int AchievementsTotal { get; private init; }

    public bool InRun { get; private init; }

    /// <summary>No save exists yet: this is the first launch.</summary>
    public bool FirstLaunch { get; private init; }

    public MetaBiome? Biome(string levelId) => _biomes.GetValueOrDefault(levelId);

    /// <summary>A landscape unknown to the progression stays open.</summary>
    public bool IsUnlocked(string levelId) => Biome(levelId)?.Unlocked ?? true;

    public static MetaView? Parse(JsonElement snapshot)
    {
        if (!snapshot.IsObject) return null;
        var achievements = snapshot.Field("achievements");
        var view = new MetaView
        {
            Profile = MetaProfile.Parse(snapshot.Field("profile")),
            Missions = snapshot.List("missions", MetaMission.Parse),
            Story = JourneyStory.Parse(snapshot.Field("story")),
            Medals = snapshot.List("medals", MedalScale.Parse),
            Unseen = snapshot.Count("unseen"),
            AchievementsUnlocked = achievements.Count("unlocked"),
            AchievementsTotal = achievements.Count("total"),
            InRun = snapshot.Flag("inRun"),
            FirstLaunch = snapshot.Field("save").Text("status") == "new"
        };
        foreach (var biome in snapshot.List("biomes", MetaBiome.Parse)) view._biomes[biome.LevelId] = biome;
        return view;
    }
}

public sealed record MetaProfile(int Level, int Into, int Needed, int Stars, bool Capped, string Title)
{
    public static MetaProfile? Parse(JsonElement profile) => profile.IsObject
        ? new(Math.Max(1, profile.Count("level", 1)), profile.Count("into"), profile.Count("needed"), profile.Count("stars"),
            profile.Flag("capped"), profile.Text("title") ?? "Voyageur")
        : null;
}

public sealed record MetaMission(string Id, string ScopeLabel, string Text, string? BiomeName, int Progress, int Target,
    bool Done, bool Echo, int Xp, string? RewardName, string? Hint)
{
    public static MetaMission? Parse(JsonElement mission) => mission.Text("id") is { } id
        ? new(id, mission.Text("scopeLabel") ?? "", mission.Text("text") ?? id, mission.Text("biomeName"), mission.Count("progress"),
            mission.Count("target"), mission.Flag("done"), mission.Flag("echo"), mission.Count("xp"), mission.Field("reward").Text("name"), mission.Text("hint"))
        : null;
}

public sealed record MetaBiome(string LevelId, bool Unlocked, int Best, string? Hint, MetaRecord? Record)
{
    public static MetaBiome? Parse(JsonElement biome) => biome.Text("levelId") is { } id
        ? new(id, biome.OptionalFlag("unlocked") ?? true, biome.Count("best"), biome.Text("hint"), MetaRecord.Parse(biome.Field("record")))
        : null;
}

/// <summary>A landscape's record in Libre. <paramref name="Seed"/> replays its terrain, with its ghost when one is stored.</summary>
public sealed record MetaRecord(long Score, int Distance, double Seconds, int Medal, string? MedalName, long Seed, bool Ghost)
{
    public static MetaRecord? Parse(JsonElement record) => record.IsObject
        ? new(record.LongCount("score"), record.Count("distance"), record.Number("seconds"), MedalScale.Tiers(record.Count("medal")),
            record.Text("medalName"), record.LongCount("seed"), record.Flag("ghost"))
        : null;
}

public sealed record MedalScale(string Name, long Score)
{
    private const int Highest = 4;

    public static int Tiers(int tier) => Math.Min(tier, Highest);

    public static MedalScale? Parse(JsonElement medal) => medal.Text("name") is { } name ? new(name, medal.LongCount("score")) : null;
}
