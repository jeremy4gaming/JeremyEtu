using System.Text.Json;
using MudBlazorWebAppJeremyEtu.Client.Pages.ImmersiveScreens.Models;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class ClientSerializationTests
{
    [Fact]
    public void GeneratedGameStateMetadataPreservesTheJavaScriptContract()
    {
        const string payload = """
            {
              "hud": { "levelId": "nebula-run", "levelName": "Nebula Run", "progress": 42, "isPaused": true },
              "levels": [{ "id": "nebula-run", "name": "Nebula Run", "difficulty": 3 }],
              "leaderboard": [{ "playerName": "Ada", "percentage": 95 }],
              "onlinePlayers": [{ "playerName": "Ada", "isLocal": true, "color": "#22d3ee" }],
              "levelPresence": { "nebula-run": 2 },
              "profile": { "displayName": "Ada" },
              "economy": { "balance": 7, "shop": [{ "name": "Cyan", "owned": true, "selected": true }] }
            }
            """;
        var state = JsonSerializer.Deserialize(payload, ImmersiveJsonContext.Default.GameState);
        Assert.NotNull(state);
        Assert.Equal(42, state.Hud.Progress);
        Assert.True(state.Hud.IsPaused);
        Assert.Equal("nebula-run", Assert.Single(state.Levels).Id);
        Assert.Equal(95, Assert.Single(state.Leaderboard).Percentage);
        Assert.Equal("Ada (toi)", Assert.Single(state.OnlinePlayers).DisplayName);
        Assert.Equal(2, state.LevelPresence["nebula-run"]);
        Assert.Equal("Ada", state.Profile?.DisplayName);
        Assert.Equal(7, state.Economy?.Balance);
        Assert.NotNull(state.Economy);
        Assert.True(Assert.Single(state.Economy.Shop).Selected);
    }

    [Fact]
    public void GeneratedSettingsMetadataKeepsDefaultsAndCaseInsensitiveInput()
    {
        var settings = JsonSerializer.Deserialize("""{"MUSICVOLUME":25,"reducedEffects":true}""",
            ImmersiveJsonContext.Default.GameSettings);
        Assert.NotNull(settings);
        Assert.Equal(25, settings.MusicVolume);
        Assert.True(settings.ReducedEffects);
        Assert.True(settings.SoundEnabled);
        Assert.Equal(82, settings.SfxVolume);
        Assert.Equal(RenderQuality.Balanced, settings.Quality);
    }
}
