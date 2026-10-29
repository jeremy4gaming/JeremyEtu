using MudBlazorWebAppJeremyEtu.Domain;
using MudBlazorWebAppJeremyEtu.Domain.Profiles;
using MudBlazorWebAppJeremyEtu.Domain.Scores;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class DomainTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 29, 12, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("a-very-long-display-name-that-is-over-32")]
    public void ProfileRejectsInvalidDisplayNames(string displayName)
    {
        Assert.Throws<DomainRuleException>(() => Profile.Create("id", displayName, null, Now));
    }

    [Fact]
    public void ProfileRejectsOversizedBio()
    {
        Assert.Throws<DomainRuleException>(() => Profile.Create("id", "Ysé", new string('x', 2049), Now));
    }

    [Fact]
    public void NewProfileStartsWithoutStarsOrRankedScores()
    {
        var profile = Profile.Create("id", "Ysé", "Voyageuse", Now);
        Assert.Equal(0, profile.TotalStars);
        Assert.Equal(0, profile.RankedScores);
        Assert.Equal("Voyageuse", profile.Bio);
    }

    [Theory]
    [InlineData("bad id!")]
    [InlineData("")]
    public void GameIdRejectsUnsafeIdentifiers(string id)
    {
        Assert.False(GameId.IsValid(id));
        Assert.Throws<DomainRuleException>(() => Score.Record("s", "p", "Ysé", id, "Nebula Run", 1, 100, 100, 3, Now));
    }

    [Theory]
    [InlineData(-1, 100, 100, 3)]
    [InlineData(10001, 100, 100, 3)]
    [InlineData(1, 101, 100, 3)]
    [InlineData(1, 100, -1, 3)]
    [InlineData(1, 100, 100, 11)]
    public void ScoreRejectsStatisticsOutOfRange(int attempts, int accuracy, int percentage, int stars)
    {
        Assert.Throws<DomainRuleException>(() => Score.Record("s", "p", "Ysé", "nebula-run", "Nebula Run", attempts, accuracy, percentage, stars, Now));
    }

    [Fact]
    public void RecordedScoreIsNeverVerified()
    {
        var score = Score.Record("s", "guest", "Voyageur", "nebula-run", "Nebula Run", 1, 100, 100, 3, Now);
        Assert.False(score.IsVerified);
    }
}
