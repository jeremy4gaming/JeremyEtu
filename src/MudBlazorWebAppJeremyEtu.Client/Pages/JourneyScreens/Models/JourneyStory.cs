using System.Text.Json;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

/// <summary>One chapter of the Voyage. <paramref name="Unlocked"/> is null when the snapshot does not say.</summary>
public sealed record MetaChapter(string Id, string Numeral, string Title, string? LevelId, string Time, string? Arrival)
{
    public const int DefaultMemories = 3;

    public string? BiomeName { get; private init; }

    public bool? Unlocked { get; init; }

    public bool Completed { get; private init; }

    public int MemoriesFound { get; private init; }

    public int MemoriesTotal { get; private init; } = DefaultMemories;

    public double BestSeconds { get; private init; }

    public static MetaChapter? Parse(JsonElement chapter)
    {
        if (chapter.Text("id") is not { } id) return null;
        var known = JourneyStory.Default.Find(id);
        var total = Math.Max(1, chapter.Count("memoriesTotal", chapter.Count("memoryCount", DefaultMemories)));
        // An explicit null means « no arrival line »; an absent one falls back to the catalogue.
        var arrival = chapter.Field("arrival").ValueKind == JsonValueKind.Null ? null : chapter.Text("arrival") ?? known?.Arrival;
        return new(id, chapter.Text("numeral") ?? known?.Numeral ?? id, chapter.Text("title") ?? known?.Title ?? id,
            chapter.Text("levelId") ?? known?.LevelId, chapter.Text("time") ?? known?.Time ?? "", arrival)
        {
            BiomeName = chapter.Text("biomeName"),
            Unlocked = chapter.OptionalFlag("unlocked"),
            Completed = chapter.Flag("completed") || chapter.Flag("done"),
            MemoriesFound = Math.Min(total, chapter.Count("memoriesFound", chapter.Count("memories"))),
            MemoriesTotal = total,
            BestSeconds = chapter.Number("bestSeconds")
        };
    }
}

/// <summary>The Voyage: its chapters, where the player stands, and the texts that depend on it.</summary>
public sealed class JourneyStory
{
    private const string DefaultEpilogue = "La caravane traverse, au lever du jour, le même sable qu'autrefois.";

    private readonly string? _resume;
    private readonly string? _epilogue;

    private JourneyStory(string? resume, string? epilogue)
    {
        _resume = resume;
        _epilogue = epilogue;
    }

    /// <summary>Copy of the catalogue (<c>meta/Catalog.ts</c>), used until the engine sends the player's progress.</summary>
    public static JourneyStory Default { get; } = new(null, null)
    {
        Chapters =
        [
            new("ch1", "I", "Le départ", "aube-des-dunes", "aube", "Le premier feu répond.") { Unlocked = true },
            new("ch2", "II", "Le vent", "les-falaises-roses", "jour", "Le vent se souvient de la route."),
            new("ch3", "III", "Les sources", "jardins-du-ciel", "crépuscule", "L'eau garde les reflets."),
            new("ch4", "IV", "La veille", "arches-de-lune", "nuit", "La nuit laisse passer."),
            new("ch5", "V", "Le retour", "aube-retrouvee", "aube retrouvée", null)
        ],
        Premise =
        [
            "Au village d'Ysé, le vent qui portait les caravanes de sable s'est tu la saison où sa grand-mère est partie.",
            "On raconte que la lumière s’est brisée en éclats le long des anciennes routes, et que les Veilleurs — des guetteurs de pierre qui éclairaient le chemin — se sont endormis.",
            "Ysé prend la vieille planche de sa grand-mère et une clochette de laiton qui ne sonne qu’auprès de la lumière. Elle part vers l’horizon."
        ]
    };

    public IReadOnlyList<MetaChapter> Chapters { get; private init; } = [];

    public IReadOnlyList<string> Premise { get; private init; } = [];

    public string Heroine { get; private init; } = "Ysé";

    public string Ending { get; private init; } = "Il y aura d’autres horizons.";

    public bool Complete { get; private init; }

    public int Memories { get; private init; }

    public int MemoryTotal { get; private init; }

    public MetaChapter First => Chapters[0];

    public MetaChapter Last => Chapters[^1];

    /// <summary>First open chapter that is not finished yet; null once the Voyage is over.</summary>
    public MetaChapter? Next => _resume is null ? Chapters.FirstOrDefault(c => !c.Completed && IsUnlocked(c)) : Find(_resume);

    /// <summary>Title screen line.</summary>
    public string Context => Next is { } next ? $"Voyage · chapitre {next.Numeral} — {next.Title}" : "Voyage accompli";

    /// <summary>Line shown on the mode card.</summary>
    public string Progress => this switch
    {
        { Complete: true } => $"Voyage accompli · souvenirs {Memories}/{MemoryTotal}",
        { Next: { } next } => $"Prochain : chapitre {next.Numeral} · {next.Title}",
        _ => "Cinq chapitres"
    };

    public static JourneyStory Parse(JsonElement story)
    {
        if (!story.IsObject) return Default;
        var chapters = story.List("chapters", MetaChapter.Parse);
        IReadOnlyList<string> premise = [.. story.Ids("premise").Where(line => line.Length > 0)];
        var epilogue = story.Field("epilogue");
        return new(story.Text("resume"), epilogue.Flag("available") ? epilogue.Text("text") ?? DefaultEpilogue : null)
        {
            Chapters = chapters.Count > 0 ? chapters : Default.Chapters,
            Premise = premise.Count > 0 ? premise : Default.Premise,
            Heroine = story.Text("heroine") ?? Default.Heroine,
            Ending = story.Text("ending") ?? Default.Ending,
            Complete = story.Flag("complete"),
            Memories = story.Count("memories"),
            MemoryTotal = story.Count("memoryTotal")
        };
    }

    public MetaChapter? Find(string? id) => Chapters.FirstOrDefault(chapter => chapter.Id == id);

    internal MetaChapter? Before(MetaChapter chapter) => Chapters.TakeWhile(c => c.Id != chapter.Id).LastOrDefault();

    /// <summary>Without an explicit state, finishing a chapter opens the next one.</summary>
    internal bool IsUnlocked(MetaChapter chapter) => chapter.Unlocked ?? Before(chapter)?.Completed ?? chapter.Id == First.Id;

    /// <summary>The chapter to offer: the preferred one while it is unfinished, else the next one, else a replay.</summary>
    public MetaChapter Pick(string? preferred)
    {
        var open = Chapters.FirstOrDefault(chapter => chapter.Id == preferred && IsUnlocked(chapter));
        return open is { Completed: false } ? open : Next ?? open ?? First;
    }

    /// <summary>Label of the title button.</summary>
    public string StartLabel(string chapterId) => Next switch
    {
        null => $"Rejouer · chapitre {(Find(chapterId) ?? First).Numeral}",
        { } next when next.Id == First.Id && !Chapters.Any(c => c.Completed) => "Commencer le voyage",
        _ => "Continuer le voyage"
    };

    /// <summary>Shown once every memory is found, as told by the snapshot or by the report of the run that just ended.</summary>
    public string? EpilogueAfter(RunReport? report) => _epilogue ?? (report is { Epilogue: true } ? DefaultEpilogue : null);
}
