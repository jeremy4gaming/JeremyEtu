using BenchmarkDotNet.Attributes;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Presence;

namespace MudBlazorWebAppJeremyEtu.Benchmarks;

[MemoryDiagnoser]
public class ValidationBenchmarks
{
    private const string LevelId = "arches-de-lune-02";

    [Benchmark]
    public bool GameIdIsValid() => GameId.IsValid(LevelId);

    [Benchmark]
    public string NormalizeLevelId() => PresenceRules.NormalizeLevelId("  " + LevelId + "  ");

    [Benchmark]
    public string NormalizePlayerName() => PresenceRules.NormalizePlayerName("  Jérémy  ");
}
