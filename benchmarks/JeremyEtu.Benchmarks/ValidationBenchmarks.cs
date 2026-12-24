using BenchmarkDotNet.Attributes;
using JeremyEtu.Contracts;
using JeremyEtu.Features.Presence;

namespace JeremyEtu.Benchmarks;

[MemoryDiagnoser]
public class ValidationBenchmarks
{
    private const string LevelId = "arches-de-lune-02";

    [Benchmark]
    public bool GameIdIsValid() => GameId.IsValid(LevelId);

    [Benchmark]
    public string NormalizeLevelId() => PresenceRules.NormalizeLevelId("  " + LevelId + "  ");

    [Benchmark]
    public string NormalizePlayerName() => PlayerName.Normalize("  Jérémy  ");
}
