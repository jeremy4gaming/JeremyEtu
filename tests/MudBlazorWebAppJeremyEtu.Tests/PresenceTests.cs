using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Presence;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class PresenceTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 29, 12, 0, 0, TimeSpan.Zero);

    private static PlayerPresenceDto Presence(string connectionId, string levelId, bool alive = true, string mode = "play") =>
        new(connectionId, "Ysé", levelId, 0, 0, 0, alive, false, false, mode, 0, 0, "#22d3ee", Now);

    [Fact]
    public void JoiningAnotherLevelReportsThePreviousLevelAndKeepsOthersOnTheNewOne()
    {
        var registry = new PlayerPresenceRegistry();
        registry.Join(Presence("a", "nebula-run"));
        registry.Join(Presence("b", "sunrise-hop"));

        var join = registry.Join(Presence("a", "sunrise-hop"));

        Assert.Equal("nebula-run", join.PreviousLevelId);
        Assert.Equal(["b"], join.OtherPlayers.Select(player => player.ConnectionId));
    }

    [Fact]
    public void RejoiningTheSameLevelReportsNoPreviousLevel()
    {
        var registry = new PlayerPresenceRegistry();
        registry.Join(Presence("a", "nebula-run"));

        Assert.Null(registry.Join(Presence("a", "nebula-run")).PreviousLevelId);
    }

    [Fact]
    public void LevelPresenceCountsOnlyAlivePlayersOutsideTheEditor()
    {
        var registry = new PlayerPresenceRegistry();
        registry.Join(Presence("a", "nebula-run"));
        registry.Join(Presence("b", "nebula-run", alive: false));
        registry.Join(Presence("c", "nebula-run", mode: "editor"));

        var counts = registry.LevelPresence();

        var level = Assert.Single(counts);
        Assert.Equal("nebula-run", level.LevelId);
        Assert.Equal(1, level.PlayerCount);
    }

    [Fact]
    public void RemovingAConnectionReturnsItsLevelAndPresence()
    {
        var registry = new PlayerPresenceRegistry();
        registry.Join(Presence("a", "nebula-run"));

        var removal = registry.Remove("a");

        Assert.Equal("nebula-run", removal?.LevelId);
        Assert.Equal("a", removal?.ConnectionId);
        Assert.Empty(registry.LevelPresence());
        Assert.Null(registry.Find("a"));
    }

    [Theory]
    [InlineData("", "unknown")]
    [InlineData("  sky-garden ", "sky-garden")]
    public void LevelIdsAreTrimmedOrDefaulted(string input, string expected)
    {
        Assert.Equal(expected, PresenceRules.NormalizeLevelId(input));
    }

    [Fact]
    public void PlayerNamesAreDefaultedAndTruncatedToThirtyTwoCharacters()
    {
        Assert.Equal("Invité", PresenceRules.NormalizePlayerName("   "));
        Assert.Equal(32, PresenceRules.NormalizePlayerName(new string('a', 40)).Length);
    }

    [Theory]
    [InlineData("")]
    [InlineData("red")]
    [InlineData("#12345")]
    [InlineData("#fff;top:0")]
    [InlineData("url(//x.example)")]
    public void InvalidColorsFallBackToTheDefaultAccent(string color) => Assert.Equal("#22d3ee", PresenceRules.NormalizeColor(color));
}
