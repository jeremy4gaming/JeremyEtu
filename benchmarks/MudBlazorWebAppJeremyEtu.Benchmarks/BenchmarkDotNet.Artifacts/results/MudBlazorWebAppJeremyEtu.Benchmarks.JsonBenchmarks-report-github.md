```

BenchmarkDotNet v0.15.8, macOS 27.2.1 (26B131) [Darwin 27.2.0]
Apple M3 Pro, 1 CPU, 12 logical and 12 physical cores
.NET SDK 11.0.100
  [Host] : .NET 11.0.0 (11.0.0, 11.0.26.53018), Arm64 RyuJIT armv8.0-a

Job=ShortRun  Toolchain=InProcessEmitToolchain  IterationCount=5  
LaunchCount=1  WarmupCount=3  

```
| Method               | Objects | Mean      | Error     | StdDev   | Ratio | RatioSD | Gen0     | Gen1     | Gen2     | Allocated | Alloc Ratio |
|--------------------- |-------- |----------:|----------:|---------:|------:|--------:|---------:|---------:|---------:|----------:|------------:|
| **Serialize**            | **100**     |  **24.57 μs** |  **0.538 μs** | **0.140 μs** |  **1.00** |    **0.01** |   **3.4180** |        **-** |        **-** |     **28 KB** |        **1.00** |
| SerializeSourceGen   | 100     |  20.83 μs |  0.596 μs | 0.155 μs |  0.85 |    0.01 |   3.3569 |        - |        - |  27.66 KB |        0.99 |
| Deserialize          | 100     |  46.37 μs |  1.557 μs | 0.241 μs |  1.89 |    0.01 |   5.0659 |   0.2441 |        - |  41.46 KB |        1.48 |
| DeserializeSourceGen | 100     |  47.97 μs |  4.989 μs | 1.296 μs |  1.95 |    0.05 |   5.0659 |   0.2441 |        - |  41.41 KB |        1.48 |
|                      |         |           |           |          |       |         |          |          |          |           |             |
| **Serialize**            | **2000**    | **513.57 μs** |  **7.529 μs** | **1.165 μs** |  **1.00** |    **0.00** | **124.0234** | **124.0234** | **124.0234** | **563.55 KB** |        **1.00** |
| SerializeSourceGen   | 2000    | 438.85 μs | 11.395 μs | 1.763 μs |  0.85 |    0.00 | 124.5117 | 124.5117 | 124.5117 |  562.3 KB |        1.00 |
| Deserialize          | 2000    | 928.67 μs | 11.759 μs | 1.820 μs |  1.81 |    0.00 |  97.6563 |  32.2266 |        - |  798.9 KB |        1.42 |
| DeserializeSourceGen | 2000    | 943.50 μs | 17.102 μs | 2.647 μs |  1.84 |    0.01 |  97.6563 |  33.2031 |        - | 798.86 KB |        1.42 |
