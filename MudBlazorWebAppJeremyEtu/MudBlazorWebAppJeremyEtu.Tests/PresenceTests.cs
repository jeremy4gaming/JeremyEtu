using MudBlazorWebAppJeremyEtu.Application.Presence;
using MudBlazorWebAppJeremyEtu.Contracts;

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
        registry.Join("a", Presence("a", "nebula-run"));
        registry.Join("b", Presence("b", "sunrise-hop"));

        var join = registry.Join("a", Presence("a", "sunrise-hop"));

        Assert.Equal("nebula-run", join.PreviousLevelId);
        Assert.Equal(["b"], join.OtherPlayers.Select(player => player.ConnectionId));
    }

    [Fact]
    public void RejoiningTheSameLevelReportsNoPreviousLevel()
    {
        var registry = new PlayerPresenceRegistry();
        registry.Join("a", Presence("a", "nebula-run"));

        Assert.Null(registry.Join("a", Presence("a", "nebula-run")).PreviousLevelId);
    }

    [Fact]
    public void LevelPresenceCountsOnlyAlivePlayersOutsideTheEditor()
    {
        var registry = new PlayerPresenceRegistry();
        registry.Join("a", Presence("a", "nebula-run"));
        registry.Join("b", Presence("b", "nebula-run", alive: false));
        registry.Join("c", Presence("c", "nebula-run", mode: "editor"));

        var counts = registry.LevelPresence();

        var level = Assert.Single(counts);
        Assert.Equal("nebula-run", level.LevelId);
        Assert.Equal(1, level.PlayerCount);
    }

    [Fact]
    public void RemovingAConnectionReturnsItsLevelAndPresence()
    {
        var registry = new PlayerPresenceRegistry();
        registry.Join("a", Presence("a", "nebula-run"));

        var removal = registry.Remove("a");

        Assert.Equal("nebula-run", removal.LevelId);
        Assert.Equal("a", removal.Player?.ConnectionId);
        Assert.Empty(registry.LevelPresence());
        Assert.Null(registry.LevelOf("a"));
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
        Assert.Equal("Invite", PresenceRules.NormalizePlayerName("   "));
        Assert.Equal(32, PresenceRules.NormalizePlayerName(new string('a', 40)).Length);
    }

    [Fact]
    public void InvalidColorsFallBackToTheDefaultAccent()
    {
        Assert.Equal("#22d3ee", PresenceRules.NormalizeColor(new string('f', 17)));
        Assert.Equal("#22d3ee", PresenceRules.NormalizeColor(""));
    }
}
