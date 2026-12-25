using JeremyEtu.Client.Islands.Journey.Models;
using static JeremyEtu.Client.Islands.Journey.Screens.JourneyText;

namespace JeremyEtu.Client.Islands.Journey.Screens;

/// <summary>The results in one sentence, read by screen readers when the run ends.</summary>
internal static class RunSummaryText
{
    public static string Zen(JourneyRunSummary summary) => $"Course terminée : {Format(summary.Distance)} mètres, en mode Zen.";

    public static string Voyage(JourneyRunSummary summary, VoyageReport report, Chapter halt)
    {
        var chapters = report.Chapters.Count;
        return $"Halte du voyage au chapitre {halt.Numeral}, {halt.Title} : {chapters} chapitre{Plural(chapters)} achevé{Plural(chapters)}, "
            + $"{report.Memories} souvenir{Plural(report.Memories)}, {Format(summary.Coins)} éclat{Plural(summary.Coins)} de lumière.";
    }

    public static string Libre(JourneyRunSummary summary, RunEndReason reason, RunReport report, LibreResult result) =>
        $"{(reason == RunEndReason.Storm ? "La tempête t’a rattrapée. " : "")}{string.Join(", ", LibreFacts(summary, report, result))}.";

    private static IEnumerable<string> LibreFacts(JourneyRunSummary summary, RunReport report, LibreResult result)
    {
        yield return $"Course terminée : {Format(summary.Distance)} mètres en {FormatTime(summary.Seconds)}";
        yield return $"{Format(summary.Score)} points";
        yield return $"{summary.GoalsDone} défi{Plural(summary.GoalsDone)} sur 3";
        if (result.Medal is { } medal) yield return $"médaille {medal.Name}{(result.IsMedalNew ? " (nouvelle)" : "")}";
        if (result.ScoreGain is { } gain) yield return $"nouveau record de points, plus {Format(gain)}";
        if (summary.BestTrick is { } trick) yield return $"meilleure figure {trick.Name}";
        if (summary.Flows > 0) yield return $"{summary.Flows} flow{Plural(summary.Flows)}";
        if (summary.CloseCalls > 0) yield return $"{summary.CloseCalls} passage{Plural(summary.CloseCalls)} au ras";
        if (result.DistanceGain is not null) yield return "nouveau record de distance";
        if (report.LevelUp is { } level) yield return $"niveau {level} atteint";
        if (report.Missions.Count is > 0 and var missions) yield return $"{missions} mission{Plural(missions)} réussie{Plural(missions)}";
    }
}
