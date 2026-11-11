using BenchmarkDotNet.Attributes;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Presence;

namespace MudBlazorWebAppJeremyEtu.Benchmarks;

[MemoryDiagnoser]
public class PresenceBenchmarks
{
    private static readonly DateTimeOffset Now = new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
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
            _registry.Join(id, PresenceRules.NewPresence(id, $"level-{i % 10}", $"Joueur {i}", "#22d3ee", Now));
        }

        _update = PresenceRules.NewPresence("conn-0", "level-0", "Joueur 0", "#22d3ee", Now) with { X = 12.5, Y = 3.2 };
    }

    [Benchmark]
    public LevelPresenceDto[] LevelPresence() => _registry.LevelPresence();

    [Benchmark]
    public int Join() =>
        _registry.Join("conn-0", PresenceRules.NewPresence("conn-0", "level-0", "Joueur 0", "#22d3ee", Now)).OtherPlayers.Count;

    [Benchmark]
    public bool Update() => _registry.Update("conn-0", _update) is not null;
}
