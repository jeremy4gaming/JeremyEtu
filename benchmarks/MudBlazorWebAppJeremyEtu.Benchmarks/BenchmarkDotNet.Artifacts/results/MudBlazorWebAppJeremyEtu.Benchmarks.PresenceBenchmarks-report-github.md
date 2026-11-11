```

BenchmarkDotNet v0.15.8, macOS 27.2.1 (26B131) [Darwin 27.2.0]
Apple M3 Pro, 1 CPU, 12 logical and 12 physical cores
.NET SDK 11.0.100
  [Host] : .NET 11.0.0 (11.0.0, 11.0.26.53018), Arm64 RyuJIT armv8.0-a

Job=ShortRun  Toolchain=InProcessEmitToolchain  IterationCount=5  
LaunchCount=1  WarmupCount=3  

```
| Method        | Players | Mean         | Error      | StdDev     | Gen0   | Gen1   | Allocated |
|-------------- |-------- |-------------:|-----------:|-----------:|-------:|-------:|----------:|
| **LevelPresence** | **50**      |  **1,715.67 ns** |  **22.843 ns** |   **5.932 ns** | **0.4902** | **0.0038** |    **4104 B** |
| Join          | 50      |    590.08 ns |   2.217 ns |   0.343 ns | 0.0982 |      - |     824 B |
| Update        | 50      |     12.04 ns |   1.758 ns |   0.272 ns |      - |      - |         - |
| **LevelPresence** | **1000**    | **27,421.84 ns** | **476.688 ns** | **123.794 ns** | **3.7842** | **0.1831** |   **31864 B** |
| Join          | 1000    |  9,413.80 ns | 150.646 ns |  23.313 ns | 1.0834 | 0.0305 |    9184 B |
| Update        | 1000    |     12.77 ns |   0.117 ns |   0.018 ns |      - |      - |         - |
