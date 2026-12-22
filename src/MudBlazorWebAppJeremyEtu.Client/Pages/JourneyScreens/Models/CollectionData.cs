using System.Text.Json;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

/// <summary>Contents of the collection screen (<c>runtime/MetaView.ts</c>).</summary>
public sealed class CollectionData
{
    public IReadOnlyList<CosmeticItem> Cosmetics { get; private init; } = [];

    public IReadOnlyList<AchievementItem> Achievements { get; private init; } = [];

    public RecordsData? Records { get; private init; }

    public static CollectionData? Parse(JsonElement collection) => collection.IsObject
        ? new()
        {
            Cosmetics = collection.List("cosmetics", CosmeticItem.Parse),
            Achievements = collection.List("achievements", AchievementItem.Parse),
            Records = RecordsData.Parse(collection.Field("records"))
        }
        : null;
}

public sealed record CosmeticItem(string Id, string Slot, string SlotLabel, string Name, string? Color, bool Owned, bool Equipped, bool Unseen, string? Hint)
{
    public static CosmeticItem? Parse(JsonElement item)
    {
        if (item.Text("id") is not { } id) return null;
        var slot = item.Text("slot") ?? "";
        return new(id, slot, item.Text("slotLabel") ?? slot, item.Text("name") ?? id, item.Text("color"), item.Flag("owned"),
            item.Flag("equipped"), item.Flag("unseen"), item.Text("hint"));
    }
}

public sealed record AchievementItem(string Id, string Name, string Text, int Xp, bool Unlocked)
{
    public static AchievementItem? Parse(JsonElement item) => item.Text("id") is { } id
        ? new(id, item.Text("name") ?? id, item.Text("text") ?? "", item.Count("xp"), item.Flag("unlocked"))
        : null;
}

/// <summary>Libre records per landscape, lifetime statistics and star rewards.</summary>
public sealed class RecordsData
{
    private readonly Dictionary<string, double> _lifetime = [with(StringComparer.Ordinal)];

    public IReadOnlyList<LevelRecordRow> Levels { get; private init; } = [];

    public int Stars { get; private init; }

    public IReadOnlyList<StarReward> StarRewards { get; private init; } = [];

    public bool IsEmpty => Levels.Count == 0 && _lifetime.Values.All(value => value <= 0);

    public double Lifetime(string statistic) => _lifetime.GetValueOrDefault(statistic);

    public static RecordsData? Parse(JsonElement records)
    {
        if (!records.IsObject) return null;
        var data = new RecordsData
        {
            Levels = records.List("levels", LevelRecordRow.Parse),
            Stars = records.Count("stars"),
            StarRewards = records.List("starRewards", StarReward.Parse)
        };
        var lifetime = records.Field("lifetime");
        if (lifetime.IsObject)
        {
            foreach (var statistic in lifetime.EnumerateObject()) data._lifetime[statistic.Name] = lifetime.Number(statistic.Name);
        }
        return data;
    }
}

public sealed record LevelRecordRow(string Name, long Score, int Distance, double Seconds, int Combo, int Medal, string? MedalName, string? TrickName)
{
    public static LevelRecordRow? Parse(JsonElement level) => level.Text("levelId") is { } id
        ? new(level.Text("name") ?? id, level.LongCount("score"), level.Count("distance"), level.Number("seconds"), level.Count("combo"),
            MedalScale.Tiers(level.Count("medal")), level.Text("medalName"), level.Field("trick").Text("name"))
        : null;
}

public sealed record StarReward(int Stars, bool IsTitle, string Name, bool Reached)
{
    /// <summary>Steps that give nothing have no name and are left out.</summary>
    public static StarReward? Parse(JsonElement reward) => reward.Text("name") is { } name
        ? new(reward.Count("stars"), reward.Text("kind") == "title", name, reward.Flag("reached"))
        : null;
}
