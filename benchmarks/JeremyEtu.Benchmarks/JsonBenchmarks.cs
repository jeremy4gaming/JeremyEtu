using System.Text.Json;
using System.Text.Json.Serialization;
using BenchmarkDotNet.Attributes;
using JeremyEtu.Features.Immersive;
using JeremyEtu.Infrastructure.Http;

namespace JeremyEtu.Benchmarks;

[MemoryDiagnoser]
public class JsonBenchmarks
{
    private static readonly JsonSerializerOptions Reflection = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    private LevelDto _level = null!;
    private string _json = null!;

    [Params(100, 2000)]
    public int Objects { get; set; }

    [GlobalSetup]
    public void Setup()
    {
        var metadata = new LevelMetadata("arches-de-lune", "Arches de lune", "Jeremy", "1", 3, 4200, "night", true, DateTimeOffset.UnixEpoch);
        var items = new LevelObjectDto[Objects];
        for (var i = 0; i < items.Length; i++)
        {
            items[i] = new LevelObjectDto($"o{i}", GameObjectType.Decoration, i * 3, 10, 2, 2, 0, "#ffffff", true, null, i);
        }

        _level = new LevelDto(metadata, items);
        _json = JsonSerializer.Serialize(_level, Reflection);
    }

    [Benchmark(Baseline = true)]
    public string Serialize() => JsonSerializer.Serialize(_level, Reflection);

    [Benchmark]
    public string SerializeSourceGen() => JsonSerializer.Serialize(_level, GameJsonContext.Default.LevelDto);

    [Benchmark]
    public object? Deserialize() => JsonSerializer.Deserialize<LevelDto>(_json, Reflection);

    [Benchmark]
    public object? DeserializeSourceGen() => JsonSerializer.Deserialize(_json, GameJsonContext.Default.LevelDto);
}
