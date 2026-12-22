using System.Text.Json;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

/// <summary>What a run brought to the progression (<c>MetaBridge.endRun()</c>).</summary>
public sealed class RunReport
{
    private static readonly (string Key, string Label)[] XpLabels =
    [
        ("distance", "Distance"), ("mastery", "Défis de course"), ("combo", "Meilleur combo"), ("medals", "Médailles"),
        ("records", "Record battu"), ("missions", "Missions"), ("chapter", "Chapitre"), ("memories", "Souvenirs"), ("achievements", "Succès")
    ];

    private IReadOnlyList<MetaMission> _missions = [];

    public bool NewBest { get; private init; }

    public int BestMultiplier { get; private init; }

    /// <summary>Experience by source, without the sources that gave nothing.</summary>
    public IReadOnlyList<(string Label, int Value)> Xp { get; private init; } = [];

    public int XpTotal { get; private init; }

    public bool LevelUp { get; private init; }

    public int LevelAfter { get; private init; }

    public IReadOnlyList<string> CompletedMissions { get; private init; } = [];

    public IReadOnlyList<string> Achievements { get; private init; } = [];

    public IReadOnlyList<string> Unlocks { get; private init; } = [];

    public IReadOnlyList<string> Biomes { get; private init; } = [];

    // Voyage.
    public bool Arrival { get; private init; }

    public bool Epilogue { get; private init; }

    public IReadOnlyList<ReportChapter> Chapters { get; private init; } = [];

    public string? NextChapter { get; private init; }

    public int Memories { get; private init; }

    // Libre.
    public RunRecords Records { get; private init; } = RunRecords.None;

    public MedalInfo? Medal { get; private init; }

    public IReadOnlyList<ChallengeResult> Challenges { get; private init; } = [];

    /// <summary>Terrain seed, to ride the same course again; null when unknown.</summary>
    public long? Seed { get; private init; }

    public bool Ghost { get; private init; }

    public bool HasRewards => CompletedMissions.Count + Achievements.Count + Unlocks.Count + Biomes.Count > 0;

    public string MissionText(string id) => _missions.FirstOrDefault(mission => mission.Id == id)?.Text ?? "une mission";

    public static RunReport? Parse(JsonElement report)
    {
        if (!report.IsObject) return null;
        var xp = report.Field("xp");
        (string Label, int Value)[] rows = [.. XpLabels.Select(entry => (entry.Label, Value: xp.Count(entry.Key))).Where(row => row.Value > 0)];
        return new()
        {
            _missions = report.List("missions", MetaMission.Parse),
            NewBest = report.Flag("newBest"),
            BestMultiplier = report.Count("bestMultiplier"),
            Xp = rows,
            XpTotal = xp.Count("total", rows.Sum(row => row.Value)),
            LevelUp = report.Flag("levelUp"),
            LevelAfter = report.Count("levelAfter"),
            CompletedMissions = report.Ids("completedMissions"),
            Achievements = report.Ids("achievements"),
            Unlocks = report.Ids("unlocks"),
            Biomes = report.Ids("biomes"),
            Arrival = report.Flag("arrival") || report.Text("reason") == JourneyRun.ArrivalReason,
            Epilogue = report.Flag("epilogue"),
            Chapters = report.List("chapters", ReportChapter.Parse),
            NextChapter = report.Text("nextChapter"),
            Memories = report.Items("memories").Count(),
            Records = RunRecords.Parse(report.Field("records")),
            Medal = MedalInfo.Parse(report.Field("medal")),
            Challenges = report.List("challenges", ChallengeResult.Parse),
            Seed = report.LongCount("seed") is > 0 and var seed ? seed : null,
            Ghost = report.Flag("ghost")
        };
    }
}

public sealed record ReportChapter(string ChapterId, double Seconds, bool NewBest, int MemoriesFound, int MemoriesTotal)
{
    public static ReportChapter? Parse(JsonElement chapter) => chapter.Text("chapterId") is { } id
        ? new(id, chapter.Number("seconds"), chapter.Flag("newBest"), chapter.Count("memoriesFound"),
            Math.Max(1, chapter.Count("memoriesTotal", MetaChapter.DefaultMemories)))
        : null;
}

public sealed record RecordLine(double Previous, double Delta, bool IsNew, bool First)
{
    /// <summary>An earlier record was beaten (a very first record is not a victory).</summary>
    public bool Beaten => IsNew && !First;

    public static RecordLine? Parse(JsonElement line) =>
        line.IsObject ? new(line.Number("previous"), line.Number("delta"), line.Flag("isNew"), line.Flag("first")) : null;
}

public sealed record RunRecords(RecordLine? Score, RecordLine? Distance, RecordLine? Seconds, RecordLine? Combo, RecordLine? Trick)
{
    public static RunRecords None { get; } = new(null, null, null, null, null);

    public static RunRecords Parse(JsonElement records) => new(RecordLine.Parse(records.Field("score")), RecordLine.Parse(records.Field("distance")),
        RecordLine.Parse(records.Field("seconds")), RecordLine.Parse(records.Field("combo")), RecordLine.Parse(records.Field("trick")));
}

public sealed record NextMedal(int Tier, string Name, int Score, int Remaining);

public sealed record MedalInfo(int Tier, string? Name, bool IsNew, NextMedal? Next)
{
    public static MedalInfo? Parse(JsonElement medal)
    {
        if (!medal.IsObject) return null;
        var next = medal.Field("next");
        return new(MedalScale.Tiers(medal.Count("tier")), medal.Text("name"), medal.Flag("isNew"),
            next.Count("score") is > 0 and var score ? new(next.Count("tier"), next.Text("name") ?? "", score, next.Count("remaining")) : null);
    }
}

public sealed record ChallengeResult(string Label, bool Done, int Progress, int Target, int Xp)
{
    public static ChallengeResult? Parse(JsonElement challenge) => challenge.Text("id") is { } id
        ? new(challenge.Text("label") ?? id, challenge.Flag("done"), challenge.Count("progress"), challenge.Count("target"), challenge.Count("xp"))
        : null;
}
