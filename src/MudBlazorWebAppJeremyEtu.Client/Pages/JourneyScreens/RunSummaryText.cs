using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;
using static MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.JourneyText;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;

/// <summary>The results in one sentence, read by screen readers when the run ends.</summary>
internal static class RunSummaryText
{
    public static string Describe(JourneyRun run, JourneyStory story) => run.Mode switch
    {
        JourneyMode.Zen => $"Course terminée : {Format(run.Summary.Distance)} mètres, en mode Zen.",
        JourneyMode.Voyage => DescribeVoyage(run, story.Find(run.ChapterId)),
        _ => (run.StormEnded ? "La tempête t'a rattrapée. " : "") + string.Join(", ", LibreFacts(run)) + "."
    };

    private static string DescribeVoyage(JourneyRun run, MetaChapter? chapter)
    {
        var chapters = run.Report?.Chapters.Count ?? 0;
        var memories = run.Report?.Memories ?? 0;
        var place = chapter is null ? "" : $" au chapitre {chapter.Numeral}, {chapter.Title}";
        return $"Halte du voyage{place} : {chapters} chapitre{Plural(chapters)} achevé{Plural(chapters)}, {memories} souvenir{Plural(memories)}, {Format(run.Summary.Coins)} éclats de lumière.";
    }

    private static IEnumerable<string> LibreFacts(JourneyRun run)
    {
        var (summary, report) = (run.Summary, run.Report);
        yield return $"Course terminée : {Format(summary.Distance)} mètres en {FormatTime(summary.Seconds)}";
        yield return $"{Format(summary.Score)} points";
        yield return $"{run.MasteryCount} défis sur 3";
        if (report?.Medal is { Tier: > 0 } medal) yield return $"médaille {medal.Name}{(medal.IsNew ? " (nouvelle)" : "")}";
        if (report?.Records.Score is { Beaten: true } score) yield return $"nouveau record de points, plus {Format((long)score.Delta)}";
        if (summary.BestTrick is { Length: > 0 } trick) yield return $"meilleure figure {trick}";
        if (summary.Flows > 0) yield return $"{summary.Flows} flow{Plural(summary.Flows)}";
        if (summary.CloseCalls > 0) yield return $"{summary.CloseCalls} passage{Plural(summary.CloseCalls)} au ras";
        if (report is { NewBest: true }) yield return "nouveau record de distance";
        if (report is { LevelUp: true }) yield return $"niveau {report.LevelAfter} atteint";
        if (report is { CompletedMissions.Count: > 0 and var missions }) yield return $"{missions} mission{Plural(missions)} réussie{Plural(missions)}";
    }
}
