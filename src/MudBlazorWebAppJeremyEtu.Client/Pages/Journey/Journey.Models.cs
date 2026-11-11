using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public partial class Journey
{
    private sealed class JourneyLevelItem
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string Subtitle { get; set; } = "";
        public string Biome { get; set; } = "";
        public int Difficulty { get; set; }
        public string AccentColor { get; set; } = "#ffe1a0";
    }

    public sealed class JourneySettings
    {
        public int Version { get; set; } = 1;
        public bool Sound { get; set; } = true;
        public JourneyVolumes Volumes { get; set; } = new();
        public string TouchButton { get; set; } = "right";
        public string ReducedMotion { get; set; } = "system";
        public string LastMode { get; set; } = "libre";
        public string? LastLevel { get; set; }
        public string? LastChapter { get; set; }
        public bool PremiseSeen { get; set; }
        // Accessibility (R4), normalized by runtime/Settings.js.
        public int TextSize { get; set; } = 100;
        public string HudContrast { get; set; } = "standard";
        public string Palette { get; set; } = "standard";
        public string JumpMode { get; set; } = "hold";
        public string SubtitleSize { get; set; } = "m";
        // Effects tier (R4 PerformanceAgent): auto / full / reduced.
        public string Graphics { get; set; } = "auto";
    }

    public sealed class JourneyVolumes
    {
        public int Master { get; set; } = 100;
        public int Music { get; set; } = 100;
        public int Sfx { get; set; } = 100;
        public int Ambient { get; set; } = 35;
    }

    public sealed class JourneyRunSummary
    {
        public string Phase { get; set; } = "";
        public string? Mode { get; set; }
        public int Distance { get; set; }
        public int Score { get; set; }
        public int Coins { get; set; }
        public int Best { get; set; }
        public int Online { get; set; } = 1;
        public int Mastery { get; set; }
        public int HighPickups { get; set; }
        public int ComboMultiplier { get; set; }
        public int ComboPoints { get; set; }
        public int FinalComboMultiplier { get; set; }
        public int FinalComboPoints { get; set; }
        public int BestComboMultiplier { get; set; }
        // Voyage (Hud.pushSummary, R2b): end reason, chapter under the rider, its memories found.
        public string? Reason { get; set; }
        public string? ChapterId { get; set; }
        public int MemoriesFound { get; set; }
        // Horizons 3.0 Flow V3: complete run data (Reason 'storm' in Libre when the storm caught the rider).
        public double Seconds { get; set; }
        public string? BestTrick { get; set; }
        public int BestTrickPoints { get; set; }
        public int Tricks { get; set; }
        public int Flows { get; set; }
        public double FlowSeconds { get; set; }
        public int MaxComboMultiplier { get; set; }
        public int CloseCalls { get; set; }
        public int? StormClosest { get; set; }
        // Progression run report (MetaBridge.endRun), parsed tolerantly by RunReport.
        public JsonElement Meta { get; set; }
    }

    // Tolerant readers: the progression payloads are owned by another agent and
    // may be absent, partial or extended; nothing here throws on shape drift.
    private static class J
    {
        public static JsonElement Get(JsonElement e, string name) =>
            e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) ? v : default;
        public static double Num(JsonElement e, string name, double fallback = 0)
        {
            var v = Get(e, name);
            return v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) && double.IsFinite(d) ? d : fallback;
        }
        public static int Int(JsonElement e, string name, int fallback = 0) =>
            (int)Math.Clamp(Math.Floor(Num(e, name, fallback)), int.MinValue, int.MaxValue);
        public static string? Str(JsonElement e, string name)
        {
            var v = Get(e, name);
            return v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        }
        public static bool Bool(JsonElement e, string name) => Get(e, name).ValueKind == JsonValueKind.True;
        public static JsonElement[] Arr(JsonElement e, string name)
        {
            var v = Get(e, name);
            return v.ValueKind == JsonValueKind.Array ? [.. v.EnumerateArray()] : [];
        }
        public static List<string> Ids(JsonElement e, string name) =>
            [.. Arr(e, name).Select(x => x.ValueKind == JsonValueKind.String ? x.GetString() : Str(x, "id")).OfType<string>()];
    }

    public sealed record MetaProfile(string Name, int Level, int Into, int Needed, int Stars, bool Capped, string Title);
    public sealed record MetaMission(string Id, string ScopeLabel, string Text, string? BiomeName, int Progress, int Target,
        bool Done, bool Echo, int Xp, string? RewardName, string? Hint)
    {
        public static MetaMission? Parse(JsonElement m)
        {
            var id = J.Str(m, "id");
            if (id is null) return null;
            return new MetaMission(id, J.Str(m, "scopeLabel") ?? "", J.Str(m, "text") ?? id, J.Str(m, "biomeName"),
                Math.Max(0, J.Int(m, "progress")), Math.Max(0, J.Int(m, "target")), J.Bool(m, "done"), J.Bool(m, "echo"),
                Math.Max(0, J.Int(m, "xp")), J.Str(J.Get(m, "reward"), "name"), J.Str(m, "hint"));
        }
    }
    public sealed record MetaBiome(string LevelId, bool Unlocked, int Best, string? Hint, MetaRecord? Record = null);

    // Flow V4: a level's Libre record (Progression recordView; snapshot biomes[].record).
    public sealed record MetaRecord(long Score, int Distance, double Seconds, int Combo, int Medal, string? MedalName, long Seed, bool Ghost,
        string? TrickName, long TrickPoints)
    {
        public static MetaRecord? Parse(JsonElement r)
        {
            if (r.ValueKind != JsonValueKind.Object) return null;
            var trick = J.Get(r, "trick");
            return new MetaRecord((long)Math.Max(0, J.Num(r, "score")), Math.Max(0, J.Int(r, "distance")), Math.Max(0, J.Num(r, "seconds")),
                Math.Max(0, J.Int(r, "combo")), Math.Clamp(J.Int(r, "medal"), 0, 4), J.Str(r, "medalName"), (long)Math.Max(0, J.Num(r, "seed")),
                J.Bool(r, "ghost"), J.Str(trick, "name"), (long)Math.Max(0, J.Num(trick, "points")));
        }
    }

    public sealed record MedalScale(int Tier, string Name, long Score);
    internal sealed record RecordLine(double Value, double Previous, double Delta, bool IsNew, bool First)
    {
        public static RecordLine? Parse(JsonElement l) => l.ValueKind == JsonValueKind.Object
            ? new RecordLine(J.Num(l, "value"), J.Num(l, "previous"), J.Num(l, "delta"), J.Bool(l, "isNew"), J.Bool(l, "first")) : null;
    }
    internal sealed record RunRecords(RecordLine? Score, RecordLine? Distance, RecordLine? Seconds, RecordLine? Combo, RecordLine? Trick)
    {
        public static RunRecords? Parse(JsonElement r) => r.ValueKind == JsonValueKind.Object
            ? new RunRecords(RecordLine.Parse(J.Get(r, "score")), RecordLine.Parse(J.Get(r, "distance")), RecordLine.Parse(J.Get(r, "seconds")),
                RecordLine.Parse(J.Get(r, "combo")), J.Get(r, "trick") is { ValueKind: JsonValueKind.Object } t
                    ? new RecordLine(J.Num(t, "points"), J.Num(t, "previous"), J.Num(t, "delta"), J.Bool(t, "isNew"), J.Bool(t, "first")) : null)
            : null;
    }
    internal sealed record NextMedal(int Tier, string Name, int Score, int Remaining);
    internal sealed record MedalInfo(int Tier, string? Name, int Previous, bool IsNew, NextMedal? Next)
    {
        public static MedalInfo? Parse(JsonElement m)
        {
            if (m.ValueKind != JsonValueKind.Object) return null;
            var next = J.Get(m, "next");
            return new MedalInfo(Math.Clamp(J.Int(m, "tier"), 0, 4), J.Str(m, "name"), Math.Clamp(J.Int(m, "previous"), 0, 4), J.Bool(m, "isNew"),
                next.ValueKind == JsonValueKind.Object ? new NextMedal(J.Int(next, "tier"), J.Str(next, "name") ?? "", Math.Max(0, J.Int(next, "score")),
                    Math.Max(0, J.Int(next, "remaining"))) : null);
        }
    }
    internal sealed record ChallengeResult(string Id, string Label, bool Done, int Progress, int Target, int Xp);

    // `metaSnapshot` (progression.md): profile, missions, biomes, equipped, unseen,
    // story, achievements {unlocked,total}, options, inRun.
    public sealed class MetaView
    {
        public MetaProfile? Profile { get; init; }
        public IReadOnlyList<MetaMission> Missions { get; init; } = [];
        public Dictionary<string, MetaBiome> Biomes { get; init; } = [with(StringComparer.Ordinal)];
        public int Unseen { get; init; }
        public int AchievementsUnlocked { get; init; }
        public int AchievementsTotal { get; init; }
        public bool InRun { get; init; }
        public MetaStory? Story { get; init; }
        // MetaBridge `save.status`: 'new' = no save yet (first launch).
        public string? SaveStatus { get; init; }
        // Flow V4: Libre medal thresholds.
        public IReadOnlyList<MedalScale> Medals { get; init; } = [];

        public static MetaView? Parse(JsonElement s)
        {
            if (s.ValueKind != JsonValueKind.Object) return null;
            var p = J.Get(s, "profile");
            var biomes = new Dictionary<string, MetaBiome>(StringComparer.Ordinal);
            foreach (var b in J.Arr(s, "biomes"))
            {
                var id = J.Str(b, "levelId");
                if (id is not null) biomes[id] = new MetaBiome(id, J.Get(b, "unlocked").ValueKind != JsonValueKind.False, Math.Max(0, J.Int(b, "best")), J.Str(b, "hint"),
                    MetaRecord.Parse(J.Get(b, "record")));
            }
            var achievements = J.Get(s, "achievements");
            return new MetaView
            {
                Profile = p.ValueKind == JsonValueKind.Object
                    ? new MetaProfile(J.Str(p, "name") ?? "Voyageur", Math.Max(1, J.Int(p, "level", 1)), Math.Max(0, J.Int(p, "into")),
                        Math.Max(0, J.Int(p, "needed")), Math.Max(0, J.Int(p, "stars")), J.Bool(p, "capped"), J.Str(p, "title") ?? "Voyageur")
                    : null,
                Missions = [.. J.Arr(s, "missions").Select(MetaMission.Parse).OfType<MetaMission>()],
                Biomes = biomes,
                Unseen = Math.Max(0, J.Int(s, "unseen")),
                AchievementsUnlocked = Math.Max(0, J.Int(achievements, "unlocked")),
                AchievementsTotal = Math.Max(0, J.Int(achievements, "total")),
                InRun = J.Bool(s, "inRun"),
                Story = MetaStory.Parse(J.Get(s, "story")),
                SaveStatus = J.Str(J.Get(s, "save"), "status"),
                Medals = [.. J.Arr(s, "medals").Select(m => J.Str(m, "name") is { } name ? new MedalScale(J.Int(m, "tier"), name, (long)J.Num(m, "score")) : null).OfType<MedalScale>()]
            };
        }
    }

    // `finishRun` report (progression.md): xp breakdown, level, missions, unlocks.
    internal sealed class RunReport
    {
        public bool NewBest { get; init; }
        public int Best { get; init; }
        public int BestMultiplier { get; init; }
        public Dictionary<string, int> Xp { get; init; } = [with(StringComparer.Ordinal)];
        public int XpTotal { get; init; }
        public int LevelAfter { get; init; }
        public bool LevelUp { get; init; }
        public List<MetaMission> Missions { get; init; } = [];
        public List<string> CompletedMissions { get; init; } = [];
        public List<string> Achievements { get; init; } = [];
        public List<string> Unlocks { get; init; } = [];
        public List<string> Biomes { get; init; } = [];
        // Voyage: end reason, chapters completed this run, next chapter, memories picked up.
        public string? Reason { get; init; }
        public bool Arrival { get; init; }
        public bool Epilogue { get; init; }
        public List<ReportChapter> Chapters { get; init; } = [];
        public string? NextChapter { get; init; }
        public int MemoriesRun { get; init; }
        // Flow V4 (Libre): records with deltas, medal, the run's challenges, seed, ghost stored.
        public RunRecords? Records { get; init; }
        public MedalInfo? Medal { get; init; }
        public List<ChallengeResult> Challenges { get; init; } = [];
        public long Seed { get; init; }
        public bool Ghost { get; init; }

        private static readonly (string Key, string Label)[] XpLabels =
        [
            ("distance", "Distance"), ("mastery", "Défis de course"), ("combo", "Meilleur combo"), ("medals", "Médailles"),
            ("records", "Record battu"), ("missions", "Missions"), ("chapter", "Chapitre"), ("memories", "Souvenirs"), ("achievements", "Succès")
        ];

        public IEnumerable<(string Label, int Value)> XpRows() =>
            XpLabels.Select(entry => (entry.Label, Xp.GetValueOrDefault(entry.Key))).Where(row => row.Item2 > 0);

        public string MissionText(string id) => Missions.FirstOrDefault(m => m.Id == id)?.Text ?? "une mission";

        public static RunReport? Parse(JsonElement r)
        {
            if (r.ValueKind != JsonValueKind.Object) return null;
            var xp = J.Get(r, "xp");
            var rows = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var (key, _) in XpLabels) rows[key] = Math.Max(0, J.Int(xp, key));
            return new RunReport
            {
                NewBest = J.Bool(r, "newBest"),
                Best = Math.Max(0, J.Int(r, "best")),
                BestMultiplier = Math.Max(0, J.Int(r, "bestMultiplier")),
                Xp = rows,
                XpTotal = Math.Max(0, J.Int(xp, "total", rows.Values.Sum())),
                LevelAfter = J.Int(r, "levelAfter"),
                LevelUp = J.Bool(r, "levelUp"),
                Missions = [.. J.Arr(r, "missions").Select(MetaMission.Parse).OfType<MetaMission>()],
                CompletedMissions = J.Ids(r, "completedMissions"),
                Achievements = J.Ids(r, "achievements"),
                Unlocks = J.Ids(r, "unlocks"),
                Biomes = J.Ids(r, "biomes"),
                Reason = J.Str(r, "reason"),
                Arrival = J.Bool(r, "arrival") || J.Str(r, "reason") == "arrival",
                Epilogue = J.Bool(r, "epilogue"),
                Chapters = [.. J.Arr(r, "chapters").Select(c => J.Str(c, "chapterId") is { } id
                    ? new ReportChapter(id, Math.Max(0, J.Num(c, "seconds")), J.Bool(c, "newBest"), Math.Max(0, J.Int(c, "memoriesFound")),
                        Math.Max(1, J.Int(c, "memoriesTotal", 3)), Math.Max(0, J.Int(c, "xp")))
                    : null).OfType<ReportChapter>()],
                NextChapter = J.Str(r, "nextChapter"),
                MemoriesRun = J.Arr(r, "memories").Length,
                Records = RunRecords.Parse(J.Get(r, "records")),
                Medal = MedalInfo.Parse(J.Get(r, "medal")),
                Challenges = [.. J.Arr(r, "challenges").Select(c => J.Str(c, "id") is { } id
                    ? new ChallengeResult(id, J.Str(c, "label") ?? id, J.Bool(c, "done"), Math.Max(0, J.Int(c, "progress")), Math.Max(0, J.Int(c, "target")),
                        Math.Max(0, J.Int(c, "xp")))
                    : null).OfType<ChallengeResult>()],
                Seed = (long)Math.Max(0, J.Num(r, "seed")),
                Ghost = J.Bool(r, "ghost")
            };
        }
    }

    internal sealed record ReportChapter(string ChapterId, double Seconds, bool NewBest, int MemoriesFound, int MemoriesTotal, int Xp);

    // One chapter of `snapshot.story.chapters` (ProgressionAgent, storySnapshot).
    // Fields added later (unlocked, completed, memories, best time) are optional:
    // missing ones fall back to the catalogue copy below and to the done chain.
    public sealed record MetaChapter(string Id, string Numeral, string Title, string? LevelId, string? BiomeName, string Time,
        string? Arrival, bool Ending, bool? Unlocked, bool Completed, int MemoriesFound, int MemoriesTotal, double BestSeconds)
    {
        public static MetaChapter? Parse(JsonElement c)
        {
            var id = J.Str(c, "id");
            if (id is null) return null;
            var fallback = FallbackChapters.FirstOrDefault(f => f.Id == id);
            var unlocked = J.Get(c, "unlocked").ValueKind switch { JsonValueKind.True => true, JsonValueKind.False => (bool?)false, _ => null };
            var total = J.Int(c, "memoriesTotal", J.Int(c, "memoryCount", 3));
            return new MetaChapter(id, J.Str(c, "numeral") ?? fallback?.Numeral ?? id, J.Str(c, "title") ?? fallback?.Title ?? id,
                J.Str(c, "levelId") ?? fallback?.LevelId, J.Str(c, "biomeName"), J.Str(c, "time") ?? fallback?.Time ?? "",
                J.Get(c, "arrival").ValueKind == JsonValueKind.Null ? null : J.Str(c, "arrival") ?? fallback?.Arrival,
                J.Bool(c, "ending") || fallback?.Ending == true, unlocked, J.Bool(c, "completed") || J.Bool(c, "done"),
                Math.Clamp(J.Int(c, "memoriesFound", J.Int(c, "memories")), 0, Math.Max(1, total)), Math.Max(1, total),
                Math.Max(0, J.Num(c, "bestSeconds")));
        }
    }

    public sealed class MetaStory
    {
        public IReadOnlyList<MetaChapter> Chapters { get; init; } = [];
        public IReadOnlyList<string> Premise { get; init; } = [];
        public string? Heroine { get; init; }
        public string? Resume { get; init; }
        public bool Complete { get; init; }
        public string? EndingLine { get; init; }
        public bool EpilogueAvailable { get; init; }
        public string? EpilogueText { get; init; }
        public int Memories { get; init; }
        public int MemoryTotal { get; init; }

        public static MetaStory? Parse(JsonElement s)
        {
            if (s.ValueKind != JsonValueKind.Object) return null;
            var epilogue = J.Get(s, "epilogue");
            return new MetaStory
            {
                Chapters = [.. J.Arr(s, "chapters").Select(MetaChapter.Parse).OfType<MetaChapter>()],
                Premise = [.. J.Arr(s, "premise").Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).Where(x => x.Length > 0)],
                Heroine = J.Str(s, "heroine"),
                Resume = J.Str(s, "resume"),
                Complete = J.Bool(s, "complete"),
                EndingLine = J.Str(s, "ending"),
                EpilogueAvailable = J.Bool(epilogue, "available"),
                EpilogueText = J.Str(epilogue, "text"),
                Memories = Math.Max(0, J.Int(s, "memories")),
                MemoryTotal = Math.Max(0, J.Int(s, "memoryTotal"))
            };
        }
    }

    // Catalogue copy (meta/Catalog.js CHAPTERS / STORY) used until the snapshot carries it.
    private static readonly MetaChapter[] FallbackChapters =
    [
        new("ch1", "I", "Le départ", "aube-des-dunes", null, "aube", "Le premier feu répond.", false, true, false, 0, 3, 0),
        new("ch2", "II", "Le vent", "les-falaises-roses", null, "jour", "Le vent se souvient de la route.", false, null, false, 0, 3, 0),
        new("ch3", "III", "Les sources", "jardins-du-ciel", null, "crépuscule", "L'eau garde les reflets.", false, null, false, 0, 3, 0),
        new("ch4", "IV", "La veille", "arches-de-lune", null, "nuit", "La nuit laisse passer.", false, null, false, 0, 3, 0),
        new("ch5", "V", "Le retour", "aube-retrouvee", null, "aube retrouvée", null, true, null, false, 0, 3, 0)
    ];
    private static readonly string[] FallbackPremise =
    [
        "Au village d'Ysé, le vent qui portait les caravanes de sable s'est tu la saison où sa grand-mère est partie.",
        "On raconte que la lumière s’est brisée en éclats le long des anciennes routes, et que les Veilleurs — des guetteurs de pierre qui éclairaient le chemin — se sont endormis.",
        "Ysé prend la vieille planche de sa grand-mère et une clochette de laiton qui ne sonne qu’auprès de la lumière. Elle part vers l’horizon."
    ];
    private const string FallbackEnding = "Il y aura d’autres horizons.";
    private const string FallbackEpilogue = "La caravane traverse, au lever du jour, le même sable qu'autrefois.";

    private IReadOnlyList<MetaChapter> Chapters => _meta?.Story is { Chapters.Count: > 0 } story ? story.Chapters : FallbackChapters;
    private IReadOnlyList<string> PremiseLines => _meta?.Story is { Premise.Count: > 0 } story ? story.Premise : FallbackPremise;
    private MetaChapter? ChapterById(string? id) => id is null ? null : Chapters.FirstOrDefault(c => c.Id == id);

    private bool IsChapterUnlocked(MetaChapter chapter)
    {
        if (chapter.Unlocked is { } known) return known;
        var chapters = Chapters;
        for (var i = 0; i < chapters.Count; i++)
            if (chapters[i].Id == chapter.Id) return i == 0 || chapters[i - 1].Completed;
        return false;
    }

    // « Continuer le voyage »: first unlocked chapter not yet completed (null when all are).
    private string? ResumeChapterId => _meta?.Story?.Resume
        ?? Chapters.FirstOrDefault(c => !c.Completed && IsChapterUnlocked(c))?.Id;

    private string PickChapter(string? preferred)
    {
        if (ChapterById(preferred) is { } chapter && IsChapterUnlocked(chapter) && !chapter.Completed) return chapter.Id;
        return ResumeChapterId ?? (ChapterById(preferred) is { } done && IsChapterUnlocked(done) ? done.Id : Chapters[0].Id);
    }

    // Epilogue: every memory found (snapshot) or granted by this run's report.
    private string? EpilogueText => _meta?.Story is { EpilogueAvailable: true } story
        ? story.EpilogueText ?? FallbackEpilogue
        : _report is { Epilogue: true } ? FallbackEpilogue : null;

    private string? LevelAccent(string? levelId) => _levels.FirstOrDefault(l => l.Id == levelId)?.AccentColor;

    // Flow V3: the Libre run ended because the storm caught the rider.
    private bool StormEnded => _runMode == "libre" && _endReason == "storm";

    private static string FormatTime(double seconds) => JourneyText.FormatTime(seconds);

    private string VoyageContext()
    {
        if (ResumeChapterId is null) return "Voyage accompli";
        var chapter = ChapterById(ResumeChapterId);
        return chapter is null ? "Voyage" : $"Voyage · chapitre {chapter.Numeral} — {chapter.Title}";
    }

    private string TitleVoyageLabel()
    {
        var resume = ChapterById(ResumeChapterId);
        if (resume is null) return $"Rejouer · chapitre {(ChapterById(_chapterId) ?? Chapters[0]).Numeral}";
        return resume.Id == Chapters[0].Id && !Chapters.Any(c => c.Completed) ? "Commencer le voyage" : "Continuer le voyage";
    }

    private string VoyageProgressText()
    {
        var story = _meta?.Story;
        if (story is { Complete: true }) return $"Voyage accompli · souvenirs {story.Memories}/{story.MemoryTotal}";
        var chapter = ChapterById(ResumeChapterId);
        return chapter is null ? "Cinq chapitres" : $"Prochain : chapitre {chapter.Numeral} · {chapter.Title}";
    }

    public sealed record CosmeticItem(string Id, string Slot, string SlotLabel, string Name, string? Color, bool Owned, bool Equipped, bool Unseen, string? Hint);
    public sealed record AchievementItem(string Id, string Name, string Text, int Xp, bool Unlocked);

    // runtime/MetaView.js `collectionView` (orchestrator export getCollection).
    public sealed record LevelRecordRow(string LevelId, string Name, long Score, int Distance, double Seconds, int Combo, int Medal, string? MedalName, string? TrickName);
    public sealed record StarReward(int Stars, string Kind, string? Name, bool Reached);

    // Flow V4 (MetaView.recordsView): Libre records per level, lifetime stats, star rewards.
    public sealed class RecordsData
    {
        public IReadOnlyList<LevelRecordRow> Levels { get; init; } = [];
        public Dictionary<string, double> Lifetime { get; init; } = [with(StringComparer.Ordinal)];
        public int Stars { get; init; }
        public IReadOnlyList<StarReward> StarRewards { get; init; } = [];

        public static RecordsData? Parse(JsonElement r)
        {
            if (r.ValueKind != JsonValueKind.Object) return null;
            var lifetime = new Dictionary<string, double>(StringComparer.Ordinal);
            var life = J.Get(r, "lifetime");
            if (life.ValueKind == JsonValueKind.Object)
                foreach (var entry in life.EnumerateObject())
                    if (entry.Value.ValueKind == JsonValueKind.Number && entry.Value.TryGetDouble(out var value) && double.IsFinite(value)) lifetime[entry.Name] = value;
            return new RecordsData
            {
                Levels = [.. J.Arr(r, "levels").Select(l => J.Str(l, "levelId") is { } id
                    ? new LevelRecordRow(id, J.Str(l, "name") ?? id, (long)Math.Max(0, J.Num(l, "score")), Math.Max(0, J.Int(l, "distance")),
                        Math.Max(0, J.Num(l, "seconds")), Math.Max(0, J.Int(l, "combo")), Math.Clamp(J.Int(l, "medal"), 0, 4), J.Str(l, "medalName"),
                        J.Str(J.Get(l, "trick"), "name"))
                    : null).OfType<LevelRecordRow>()],
                Lifetime = lifetime,
                Stars = Math.Max(0, J.Int(r, "stars")),
                StarRewards = [.. J.Arr(r, "starRewards").Select(x => new StarReward(J.Int(x, "stars"), J.Str(x, "kind") ?? "none", J.Str(x, "name"), J.Bool(x, "reached")))]
            };
        }
    }

    public sealed class CollectionData
    {
        public IReadOnlyList<CosmeticItem> Cosmetics { get; init; } = [];
        public IReadOnlyList<AchievementItem> Achievements { get; init; } = [];
        public RecordsData? Records { get; init; }

        public static CollectionData? Parse(JsonElement c)
        {
            if (c.ValueKind != JsonValueKind.Object) return null;
            return new CollectionData
            {
                Cosmetics = [.. J.Arr(c, "cosmetics").Select(x => J.Str(x, "id") is { } id
                    ? new CosmeticItem(id, J.Str(x, "slot") ?? "", J.Str(x, "slotLabel") ?? J.Str(x, "slot") ?? "", J.Str(x, "name") ?? id,
                        J.Str(x, "color"), J.Bool(x, "owned"), J.Bool(x, "equipped"), J.Bool(x, "unseen"), J.Str(x, "hint"))
                    : null).OfType<CosmeticItem>()],
                Achievements = [.. J.Arr(c, "achievements").Select(x => J.Str(x, "id") is { } id
                    ? new AchievementItem(id, J.Str(x, "name") ?? id, J.Str(x, "text") ?? "", Math.Max(0, J.Int(x, "xp")), J.Bool(x, "unlocked"))
                    : null).OfType<AchievementItem>()],
                Records = RecordsData.Parse(J.Get(c, "records"))
            };
        }
    }
}
