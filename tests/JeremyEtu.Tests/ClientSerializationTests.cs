using System.Text.Json;
using JeremyEtu.Client.Islands.Immersive.Models;

namespace JeremyEtu.Tests;

public sealed class ClientSerializationTests
{
    [Fact]
    public void GeneratedGameStateMetadataPreservesTheJavaScriptContract()
    {
        const string payload = """
            {
              "run": { "levelId": "storm-line", "phase": "stopped", "isStarting": true, "progress": 42, "attempts": 3, "isRecord": true, "place": 2 },
              "levels": [{ "id": "nebula-run", "name": "Nebula Run", "difficulty": 3 }, { "id": "storm-line", "best": 42, "coins": 1 }],
              "leaderboard": [{ "playerName": "Ada", "attempts": 3, "percentage": 95 }],
              "levelPresence": { "nebula-run": 2 },
              "notice": null,
              "playerName": "Ada",
              "economy": { "balance": 7, "shop": [{ "color": "#f472b6", "name": "Rose", "owned": true, "selected": true }] },
              "settings": { "soundEnabled": false, "musicVolume": 25, "quality": "high" }
            }
            """;
        var state = JsonSerializer.Deserialize(payload, ImmersiveJsonContext.Default.GameState);
        Assert.NotNull(state);
        Assert.Equal(new() { LevelId = "storm-line", Phase = Phase.Stopped, IsStarting = true, Progress = 42, Attempts = 3, IsRecord = true, Place = 2 }, state.Run);
        Assert.Equal((42, 1), (state.Level?.Best, state.Level?.Coins));
        Assert.Null(state.NextLevel);
        Assert.Equal((3, 95), (Assert.Single(state.Leaderboard).Attempts, state.Leaderboard[0].Percentage));
        Assert.Equal(2, state.LevelPresence["nebula-run"]);
        Assert.Equal("Ada", state.PlayerName);
        Assert.Equal((7, "#f472b6"), (state.Economy.Balance, state.Economy.Color));
        Assert.Equal(new() { SoundEnabled = false, MusicVolume = 25, SfxVolume = 82, Quality = RenderQuality.High }, state.Settings);
    }
}
