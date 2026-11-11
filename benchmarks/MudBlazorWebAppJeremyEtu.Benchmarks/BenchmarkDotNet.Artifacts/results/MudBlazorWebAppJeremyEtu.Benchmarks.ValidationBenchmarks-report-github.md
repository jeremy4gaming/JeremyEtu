```

BenchmarkDotNet v0.15.8, macOS 27.2.1 (26B131) [Darwin 27.2.0]
Apple M3 Pro, 1 CPU, 12 logical and 12 physical cores
.NET SDK 11.0.100
  [Host] : .NET 11.0.0 (11.0.0, 11.0.26.53018), Arm64 RyuJIT armv8.0-a

Job=ShortRun  Toolchain=InProcessEmitToolchain  IterationCount=5  
LaunchCount=1  WarmupCount=3  

```
| Method              | Mean     | Error    | StdDev   | Gen0   | Allocated |
|-------------------- |---------:|---------:|---------:|-------:|----------:|
| GameIdIsValid       | 19.69 ns | 0.252 ns | 0.065 ns |      - |         - |
| NormalizeLevelId    | 25.14 ns | 0.174 ns | 0.027 ns | 0.0067 |      56 B |
| NormalizePlayerName | 10.26 ns | 0.054 ns | 0.008 ns | 0.0048 |      40 B |
