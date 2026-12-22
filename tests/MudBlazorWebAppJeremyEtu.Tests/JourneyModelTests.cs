using System.Text.Json;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class JourneyModelTests
{
    [Fact]
    public void FinishingAChapterOpensTheNextOneWhenTheSnapshotDoesNotSay()
    {
        var story = Story("""{"chapters":[{"id":"ch1","done":true},{"id":"ch2"},{"id":"ch3"}]}""");
        Assert.Equal([true, true, false], story.Chapters.Select(story.IsUnlocked));
        Assert.Equal("ch2", story.Next?.Id);
        Assert.Equal("Le vent", story.Next?.Title);
        Assert.Equal("Continuer le voyage", story.StartLabel("ch2"));
    }

    [Fact]
    public void ANewStoryStartsAtItsFirstChapter()
    {
        Assert.Equal("ch1", JourneyStory.Default.Next?.Id);
        Assert.Equal("ch1", JourneyStory.Default.Pick("ch4").Id);
        Assert.Equal("Commencer le voyage", JourneyStory.Default.StartLabel("ch1"));
        Assert.Null(JourneyStory.Default.EpilogueAfter(null));
        Assert.Same(JourneyStory.Default, JourneyStory.Parse(default));
    }

    [Fact]
    public void AFinishedStoryOffersToReplayTheChosenChapter()
    {
        var story = Story("""
            {"complete":true,"memories":15,"memoryTotal":15,"epilogue":{"available":true,"text":"Fin."},
             "chapters":[{"id":"ch1","completed":true},{"id":"ch2","completed":true,"arrival":null}]}
            """);
        Assert.Null(story.Next);
        Assert.Equal("Voyage accompli", story.Context);
        Assert.Equal("Voyage accompli · souvenirs 15/15", story.Progress);
        Assert.Equal("ch2", story.Pick("ch2").Id);
        Assert.Equal("Rejouer · chapitre II", story.StartLabel("ch2"));
        Assert.Equal("Fin.", story.EpilogueAfter(null));
        Assert.Null(story.Last.Arrival);
    }

    [Fact]
    public void APatchOnlyChangesWhatItCarries()
    {
        var settings = new JourneySettings { Palette = StatePalette.Colorblind, LastLevel = "dunes" };
        var changed = settings.With(new() { Volumes = new() { Sfx = 20 }, TextSize = 150 });
        Assert.Equal(settings with { TextSize = 150, Volumes = new() { Sfx = 20 } }, changed);
        Assert.Equal("""{"volumes":{"sfx":20},"textSize":150}""",
            JsonSerializer.Serialize(new JourneySettingsPatch { Volumes = new() { Sfx = 20 }, TextSize = 150 }, JsonSerializerOptions.Web));
    }

    [Fact]
    public void TheBestComboNeverGoesDownDuringARun()
    {
        var run = new JourneyRun(JourneyMode.Libre);
        Assert.False(run.Apply(new() { Phase = "paused", BestComboMultiplier = 5, Mastery = 0b101 }));
        Assert.Equal(2, run.MasteryCount);
        Assert.True(run.Apply(new() { Phase = "finished", Reason = "storm", BestComboMultiplier = 2 }));
        Assert.Equal(5, run.BestCombo);
        Assert.True(run.StormEnded);
        Assert.False(run.Arrived);
    }

    private static JourneyStory Story(string json) => JourneyStory.Parse(JsonElement.Parse(json));
}
