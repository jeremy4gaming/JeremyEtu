using static JeremyEtu.Client.Islands.Journey.Models.JourneyText;

namespace JeremyEtu.Client.Islands.Journey.Models;

/// <summary>Where the next run goes, in the words of the title screen: a chapter of the Voyage, or a landscape of Libre and Zen.</summary>
/// <param name="LevelId">Its landscape, shown behind the menu.</param>
/// <param name="Rank">Which one it is among the others.</param>
/// <param name="Detail">What there is to see, or what has been done there.</param>
/// <param name="Lock">What opens it; null once it is open.</param>
public sealed record Place(string LevelId, string Rank, string Name, string Detail, string? Lock)
{
    internal static Place Of(JourneyStory story, string chapterId)
    {
        var (index, chapter) = story.Chapters.Index().Single(entry => entry.Item.Id == chapterId);
        var time = chapter.BestSeconds > 0 ? $" · meilleur temps {FormatTime(chapter.BestSeconds)}" : "";
        return new(
            chapter.LevelId,
            $"Chapitre {chapter.Numeral} sur {story.Last.Numeral} · {chapter.Time}",
            chapter.Title,
            $"Souvenirs {chapter.MemoriesFound}/{chapter.MemoriesTotal}{time}",
            chapter.Unlocked ? null : $"Termine le chapitre {story.Chapters[index - 1].Numeral} pour ouvrir ce chemin.");
    }

    internal static Place Of(IReadOnlyList<JourneyLevel> levels, Biome biome)
    {
        var (index, level) = levels.Index().Single(entry => entry.Item.Id == biome.LevelId);
        return new(level.Id, $"Paysage {index + 1} sur {levels.Count}", level.Name, level.Subtitle, biome.Unlocked ? null : biome.Hint);
    }
}
