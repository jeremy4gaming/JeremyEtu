using System.Text.Json;
using System.Text.Json.Serialization;
using JeremyEtu.Features.Immersive;
using JeremyEtu.Features.Presence;
using JeremyEtu.Infrastructure.Http;

namespace JeremyEtu.Tests;

public sealed class GameJsonContextTests
{
    private static readonly JsonSerializerOptions Reflection = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    [Fact]
    public void LevelDtoSerializesLikeTheReflectionSerializer()
    {
        var level = new LevelDto(
            new LevelMetadata("arches", "Arches", "Jeremy", "1", 3, 4200.5, "night", true, DateTimeOffset.UnixEpoch),
            [new LevelObjectDto("o1", GameObjectType.Saw, 1.5, 2, 3, 4, 0, "#fff", true, null, 7)]);

        var generated = JsonSerializer.Serialize(level, GameJsonContext.Default.LevelDto);

        Assert.Equal(JsonSerializer.Serialize(level, Reflection), generated);
        Assert.Contains("\"type\":\"Saw\"", generated, StringComparison.Ordinal);
        Assert.Equivalent(level.Objects, JsonSerializer.Deserialize(generated, GameJsonContext.Default.LevelDto)!.Objects);
    }

    [Fact]
    public void PlayerPresenceDtoUsesCamelCasePropertyNames()
    {
        var presence = new PlayerPresenceDto("c1", "Jeremy", "level", 1, 2, 3, true, false, false, 4, 5, "#22d3ee");

        var json = JsonSerializer.Serialize(presence, GameJsonContext.Default.PlayerPresenceDto);

        Assert.Contains("\"connectionId\":\"c1\"", json, StringComparison.Ordinal);
        Assert.Equal(JsonSerializer.Serialize(presence, Reflection), json);
    }
}
