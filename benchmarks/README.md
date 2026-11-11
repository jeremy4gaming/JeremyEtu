# Benchmarks

Mesures BenchmarkDotNet des chemins chauds du serveur (présence, validation d'identifiants, sérialisation JSON des niveaux).

```sh
dotnet run -c Release --project benchmarks/MudBlazorWebAppJeremyEtu.Benchmarks -- --filter '*' --inProcess
```

`--inProcess` est nécessaire tant que BenchmarkDotNet ne reconnaît pas `net11.0` comme runtime cible. Ajouter `--job short` pour une mesure rapide (moins précise).
