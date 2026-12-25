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
    public void TheStoryOffersTheChapterToCompleteThenAnyOfThem()
    {
        var first = JourneyMessages.FirstVisit.Progress.Story;
        Assert.Equal("ch1", first.Pick(null).Id);
        // Not open yet.
        Assert.Equal("ch1", first.Pick("ch4").Id);

        var later = JourneyMessages.LaterVisit.Progress.Story;
        Assert.Equal("ch2", later.Pick("ch1").Id);
        Assert.Equal((3, 15), (later.Memories, later.MemoryTotal));

        var over = JourneyMessages.VoyageOver.Story;
        Assert.Null(over.Next);
        Assert.Equal("ch2", over.Pick("ch2").Id);
        Assert.Equal("ch1", over.Pick(null).Id);
    }

    [Fact]
    public void TheEpilogueWaitsForEveryMemory()
    {
        var chapters = JourneyMessages.VoyageOver.Chapters;
        Assert.StartsWith("La caravane traverse", new JourneyStory(chapters).Epilogue, StringComparison.Ordinal);
        Assert.Null(new JourneyStory([chapters[0] with { MemoriesFound = 2 }, .. chapters.Skip(1)]).Epilogue);
        Assert.Null(JourneyMessages.FirstVisit.Progress.Story.Epilogue);
    }

    // ------------------------------------------------------------------ text
    [Fact]
    public void NumbersAndTimesAreThoseOfAFrenchReader()
    {
        Assert.Equal("1\u202F234", JourneyText.Format(1234));
        Assert.Equal("9\u202F000\u202F000\u202F000", JourneyText.Format(9_000_000_000L));
        Assert.Equal(["0:00", "1:05", "10:00"], [JourneyText.FormatTime(0), JourneyText.FormatTime(65.4), JourneyText.FormatTime(600)]);
        Assert.Equal(["", "", "s", "x"], [JourneyText.Plural(0), JourneyText.Plural(1), JourneyText.Plural(2), JourneyText.Plural(2, "x")]);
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
        Assert.Equal("Bronze", result.NextMedal?.Name);
        Assert.Null(result.HeldScore);
        Assert.Equal((null, null, null, null, null), (result.ScoreGain, result.DistanceGain, result.SecondsGain, result.ComboGain, result.TrickGain));
    }

    [Fact]
    public void ABetterRunTellsWhatItAddedToTheRecord()
    {
        var result = Result(JourneyMessages.Run("end-libre"));
        Assert.False(result.IsFirstRecord);
        Assert.Equal(("Argent", "Or"), (result.Medal?.Name, result.NextMedal?.Name));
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
        Assert.Equal("Argent", result.Medal?.Name);
        Assert.Equal((null, null, 1), (result.ScoreGain, result.DistanceGain, result.ComboGain));
    }

    private static LibreResult Result(JourneyRunSummary summary) =>
        new(summary, summary.End!.Report!.Libre!.Previous, summary.End.Progress.Medals);
}
