namespace JeremyEtu.Client.Islands.Journey.Models;

/// <summary>The Voyage: its chapters, where the player stands, and the words that depend on it.</summary>
public sealed class JourneyStory(IReadOnlyList<Chapter> chapters)
{
    public const string Heroine = "Ysé";

    /// <summary>Last line of the Voyage.</summary>
    public const string Ending = "Il y aura d’autres horizons.";

    public static IReadOnlyList<string> Premise { get; } =
    [
        "Au village d’Ysé, le vent qui portait les caravanes de sable s’est tu la saison où sa grand-mère est partie.",
        "On raconte que la lumière s’est brisée en éclats le long des anciennes routes, et que les Veilleurs — des guetteurs de pierre qui éclairaient le chemin — se sont endormis.",
        "Ysé prend la vieille planche de sa grand-mère et une clochette de laiton qui ne sonne qu’auprès de la lumière. Elle part vers l’horizon."
    ];

    public IReadOnlyList<Chapter> Chapters => chapters;

    public Chapter First => chapters[0];

    public Chapter Last => chapters[^1];

    /// <summary>The first one still to be completed; null once the Voyage is over.</summary>
    public Chapter? Next => chapters.FirstOrDefault(chapter => !chapter.Completed);

    public int Memories => chapters.Sum(chapter => chapter.MemoriesFound);

    public int MemoryTotal => chapters.Sum(chapter => chapter.MemoriesTotal);

    /// <summary>Told at the end of the Voyage, once every memory is found.</summary>
    public string? Epilogue => Next is null && Memories == MemoryTotal ? "La caravane traverse, au lever du jour, le même sable qu’autrefois." : null;

    /// <summary>Line of the title screen.</summary>
    public string Context => Next is { } next ? $"Voyage · chapitre {next.Numeral} — {next.Title}" : "Voyage accompli";

    /// <summary>Line of the mode card.</summary>
    public string Progress => Next is { } next
        ? $"Prochain : chapitre {next.Numeral} · {next.Title}"
        : $"Voyage accompli · souvenirs {Memories}/{MemoryTotal}";

    public Chapter Find(string id) => chapters.Single(chapter => chapter.Id == id);

    /// <summary>The chapter to offer: the preferred one while it is to be completed, else the next one, else a replay.</summary>
    public Chapter Pick(string? preferred)
    {
        var open = chapters.FirstOrDefault(chapter => chapter.Unlocked && chapter.Id == preferred);
        return open is { Completed: false } ? open : Next ?? open ?? First;
    }

    /// <summary>Label of the title button.</summary>
    /// <param name="chapterId">The one to replay when nothing is left.</param>
    public string StartLabel(string chapterId) => Next switch
    {
        null => $"Rejouer · chapitre {Find(chapterId).Numeral}",
        { } next when next.Id == First.Id => "Commencer le voyage",
        _ => "Continuer le voyage"
    };
}
