using System.Text.Json;
using BenchmarkDotNet.Attributes;
using JeremyEtu.Features.Immersive;
using JeremyEtu.Infrastructure.Http;

namespace JeremyEtu.Benchmarks;

/// <summary>What a score costs the server: the longest run of Immersive, played again from its jumps.</summary>
[MemoryDiagnoser]
public class RaceBenchmarks
{
    private const string LongestCourse = "orbit-flip";
    private static readonly string Repository = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../.."));

    private Course _course = null!;
    private int[] _jumps = null!;

    [GlobalSetup]
    public void Setup()
    {
        var level = JsonSerializer.Deserialize(Read($"src/JeremyEtu/App_Data/levels/immersive/{LongestCourse}.json"), GameJsonContext.Default.LevelDto)!;
        _course = Course.From(level);
        _jumps = JsonElement.Parse(Read("tests/shared/races.json")).GetProperty("races").EnumerateArray()
            .First(race => race.GetProperty("course").ValueEquals(LongestCourse) && race.GetProperty("finished").GetBoolean())
            .GetProperty("jumps").Deserialize<int[]>()!;
        if (Replay() != 100) throw new InvalidOperationException("The run no longer finishes: npm run races:write.");
    }

    [Benchmark]
    public int Replay() => RaceReplay.Play(_course, _jumps).Percentage;

    private static string Read(string path) => File.ReadAllText(Path.Combine(Repository, path));
}
