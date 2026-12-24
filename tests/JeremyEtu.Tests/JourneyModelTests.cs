using System.Text.Json;
using System.Text.Json.Nodes;
using JeremyEtu.Client.Islands.Journey.Models;

namespace JeremyEtu.Tests;

public sealed class JourneyModelTests
{
    public static TheoryData<string> Messages => [.. JourneyMessages.Names];

    /// <summary>A field added, renamed or removed on one side only stops here.</summary>
    [Theory]
    [MemberData(nameof(Messages))]
    public void ThePageKnowsEveryFieldOfTheMessagesOfTheEngine(string message)
    {
        var (kept, sent) = JourneyMessages.ThroughThePage(message);
        Assert.True(JsonNode.DeepEquals(sent, kept), $"{message}.json, once read by the page:\n{kept}");
    }

    // ------------------------------------------------------------------ story
    [Fact]
    public void ANewStoryStartsAtItsFirstChapter()
    {
        var story = JourneyMessages.FirstVisit.Progress.Story;
        Assert.Equal("ch1", story.Next?.Id);
        Assert.Equal("ch1", story.Pick(null).Id);
        // Not open yet.
        Assert.Equal("ch1", story.Pick("ch4").Id);
        Assert.Equal("Commencer le voyage", story.StartLabel("ch1"));
        Assert.Null(story.Epilogue);
    }

    [Fact]
    public void TheStoryGoesOnAtTheFirstChapterToComplete()
    {
        var story = JourneyMessages.LaterVisit.Progress.Story;
        Assert.Equal("ch2", story.Next?.Id);
        Assert.Equal("ch2", story.Pick("ch1").Id);
        Assert.Equal("Voyage · chapitre II — Le vent", story.Context);
        Assert.Equal("Prochain : chapitre II · Le vent", story.Progress);
        Assert.Equal("Continuer le voyage", story.StartLabel("ch2"));
        Assert.Equal((3, 15), (story.Memories, story.MemoryTotal));
    }

    [Fact]
    public void AFinishedStoryOffersToReplayTheChosenChapter()
    {
        var story = JourneyMessages.VoyageOver.Story;
        Assert.Null(story.Next);
        Assert.Equal("Voyage accompli", story.Context);
        Assert.Equal("Voyage accompli · souvenirs 15/15", story.Progress);
        Assert.Equal("ch2", story.Pick("ch2").Id);
        Assert.Equal("ch1", story.Pick(null).Id);
        Assert.Equal("Rejouer · chapitre II", story.StartLabel("ch2"));
    }

    [Fact]
    public void TheEpilogueWaitsForEveryMemory()
    {
        var chapters = JourneyMessages.VoyageOver.Chapters;
        Assert.StartsWith("La caravane traverse", new JourneyStory(chapters).Epilogue, StringComparison.Ordinal);
        Assert.Null(new JourneyStory([chapters[0] with { MemoriesFound = 2 }, .. chapters.Skip(1)]).Epilogue);
    }

    // ------------------------------------------------------------------ settings
    [Fact]
    public void APatchChangesWhatItCarriesAndNothingElse()
    {
        var settings = JourneyMessages.Settings;
        var patch = new JourneySettingsPatch { Volumes = new() { Sfx = 25 }, TextSize = 150 };
        Assert.Equal(settings with { TextSize = 150, Volumes = settings.Volumes with { Sfx = 25 } }, settings.With(patch));
        Assert.Equal("""{"volumes":{"sfx":25},"textSize":150}""", JsonSerializer.Serialize(patch, JsonSerializerOptions.Web));
    }

    [Fact]
    public void EverySettingCanBeChanged()
    {
        var everything = JourneyMessages.Read<JourneySettingsPatch>("settings");
        Assert.Equal(JourneyMessages.Settings, new JourneySettings().With(everything));
    }

    // ------------------------------------------------------------------ results
    [Fact]
    public void AVeryFirstRunBeatsNothing()
    {
        var result = Result(JourneyMessages.Run("end-libre-first"));
        Assert.True(result.IsFirstRecord);
        Assert.Null(result.Medal);
        Assert.False(result.IsMedalNew);
        Assert.Equal("Bronze", result.NextMedal?.Name);
        Assert.Null(result.HeldScore);
        Assert.Equal((null, null, null, null, null), (result.ScoreGain, result.DistanceGain, result.SecondsGain, result.ComboGain, result.TrickGain));
    }

    [Fact]
    public void ABetterRunTellsWhatItAddedToTheRecord()
    {
        var result = Result(JourneyMessages.Run("end-libre"));
        Assert.False(result.IsFirstRecord);
        Assert.Equal(("Argent", true, "Or"), (result.Medal?.Name, result.IsMedalNew, result.NextMedal?.Name));
        Assert.Equal((7190, 1200), (result.ScoreGain, result.DistanceGain));
        Assert.Equal(73.2, result.SecondsGain!.Value, 6);
        // The first run had neither a chain nor a figure to beat.
        Assert.Null(result.ComboGain);
        Assert.Null(result.TrickGain);
        Assert.Null(result.HeldScore);
    }

    [Fact]
    public void AWeakerRunLeavesTheRecordToBeat()
    {
        var best = JourneyMessages.LaterVisit.Progress.Biomes[0].Record!;
        var run = JourneyMessages.Run("end-libre") with { Score = 8200, Distance = 2100, BestCombo = 5 };
        var result = new LibreResult(run, best, JourneyMessages.LaterVisit.Progress.Medals);
        Assert.Equal(8640, result.HeldScore);
        Assert.Equal(("Argent", false), (result.Medal?.Name, result.IsMedalNew));
        Assert.Equal((null, null, 1), (result.ScoreGain, result.DistanceGain, result.ComboGain));
    }

    private static LibreResult Result(JourneyRunSummary summary) =>
        new(summary, summary.End!.Report!.Libre!.Previous, summary.End.Progress.Medals);
}
