using BenchmarkDotNet.Running;

namespace MudBlazorWebAppJeremyEtu.Benchmarks;

internal static class BenchmarkEntryPoint
{
    private static void Main(string[] args) =>
        BenchmarkSwitcher.FromAssembly(typeof(BenchmarkEntryPoint).Assembly).Run(args);
}
