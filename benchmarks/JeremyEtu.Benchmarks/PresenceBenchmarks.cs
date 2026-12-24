using BenchmarkDotNet.Attributes;
using JeremyEtu.Contracts;
using JeremyEtu.Features.Presence;

namespace JeremyEtu.Benchmarks;

[MemoryDiagnoser]
public class PresenceBenchmarks
{
    private PlayerPresenceRegistry _registry = null!;
    private PlayerPresenceDto _update = null!;

    [Params(50, 1000)]
    public int Players { get; set; }

    [GlobalSetup]
    public void Setup()
    {
        _registry = new PlayerPresenceRegistry();
        for (var i = 0; i < Players; i++)
        {
            var id = $"conn-{i}";
            _registry.Join(PresenceRules.NewPresence(id, $"level-{i % 10}", $"Joueur {i}", "#22d3ee"));
        }

        _update = PresenceRules.NewPresence("conn-0", "level-0", "Joueur 0", "#22d3ee") with { X = 12.5, Y = 3.2 };
    }

    [Benchmark]
    public LevelPresenceDto[] LevelPresence() => _registry.LevelPresence();

    [Benchmark]
    public int Join() =>
        _registry.Join(PresenceRules.NewPresence("conn-0", "level-0", "Joueur 0", "#22d3ee")).OtherPlayers.Length;

    [Benchmark]
    public void Update() => _registry.Update(_update);
}
