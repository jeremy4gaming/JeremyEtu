# Mesures du serveur

Ce qui tourne à chaque message ou à chaque score, avec BenchmarkDotNet :

| Fichier | Ce qu’il mesure |
| --- | --- |
| `RaceBenchmarks` | rejouer la plus longue course d’Immersive avant de garder un score : environ 0,5 ms et 190 octets sur un Mac |
| `PresenceBenchmarks` | la liste des joueurs, avec 50 et 1 000 personnes |
| `JsonBenchmarks` | écrire et lire une course en JSON, avec et sans code généré |
| `ValidationBenchmarks` | vérifier un identifiant, nettoyer un pseudo |

```sh
dotnet run -c Release --project benchmarks/JeremyEtu.Benchmarks -- --filter '*' --inProcess
```

`--inProcess` est nécessaire tant que BenchmarkDotNet ne connaît pas `net11.0`. `--job short` donne une mesure rapide, moins précise.
