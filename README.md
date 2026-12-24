<div align="center">

<img src="src/JeremyEtu/wwwroot/favicon.svg" alt="" width="84" height="84" />

# Jeremy Lab

**Le site de Jérémy Boulet, développeur .NET : deux jeux et un outil qui s’essaient dans le navigateur, et Echo, un jeu Unity en développement.**

[![CI](https://img.shields.io/github/actions/workflow/status/jeremy4gaming/JeremyEtu/ci.yml?branch=develop&style=flat-square&label=CI)](https://github.com/jeremy4gaming/JeremyEtu/actions/workflows/ci.yml)
![.NET 11](https://img.shields.io/badge/.NET-11-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![Blazor](https://img.shields.io/badge/Blazor-SSR%20et%20%C3%AElots-512BD4?style=flat-square&logo=blazor&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-WebGPU-000000?style=flat-square&logo=threedotjs&logoColor=white)

[**Voir le site**](https://jeremyetu.azurewebsites.net/) ·
[Jeux](docs/jeux.md) ·
[Déploiement](docs/deploiement.md) ·
[Maintenance](docs/maintenance.md)

<a href="https://jeremyetu.azurewebsites.net/"><img src="docs/images/accueil.jpg" alt="La page d’accueil : le film des jeux, puis une coupe des dunes d’Horizons qui se joue" width="880" /></a>

</div>

## Ce qu’il y a dedans

<table>
  <tr>
    <td width="50%"><img src="docs/images/horizons.jpg" alt="Un glisseur dans un désert de dunes" /><br /><sub><b>Horizons</b> : un jeu de glisse en 3D, avec Three.js et WebGPU</sub></td>
    <td width="50%"><img src="docs/images/immersive.jpg" alt="Un cube et trois robots en course" /><br /><sub><b>Immersive</b> : une course à un bouton, en direct contre les autres joueurs (SignalR) ou contre trois robots</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/atelier.jpg" alt="Une pièce cotée" /><br /><sub><b>Atelier dessin</b> : tracer une pièce, régler ses longueurs et ses angles, l’exporter à l’échelle réelle</sub></td>
    <td width="50%"><img src="docs/images/echo.jpg" alt="Un village au pied d’un moulin" /><br /><sub><b>Echo</b> : un jeu de plateforme 3D en développement avec Unity, pour PC et Mac (image de concept)</sub></td>
  </tr>
</table>

La page [`/sous-le-capot`](https://jeremyetu.azurewebsites.net/sous-le-capot) suit une course d’Immersive de bout en bout, avec le vrai code du jeu :
un robot la cherche, six écrans la jouent, le serveur la vérifie.

## Les choix techniques

- **Du HTML pour lire, Blazor pour jouer.** Le serveur écrit les pages de contenu, sans Blazor ni WebAssembly dans le navigateur. Les deux jeux et
  l’Atelier sont trois îlots `InteractiveAuto` : la première visite tourne sur le serveur, les suivantes en WebAssembly.
- **Le serveur rejoue les courses.** Pour classer un score, le navigateur envoie les pas des sauts, jamais le résultat. Le serveur rejoue la course en C#,
  avec les mêmes calculs que le jeu en TypeScript. Un test compare les deux au dernier chiffre près.
- **Un pas de temps fixe.** Les deux jeux avancent de 1/120 de seconde, quel que soit l’écran. Dans Immersive, un appui compte aussi au moment exact où
  il a eu lieu : les mêmes appuis donnent la même partie, de 30 à 240 Hz.
- **Un robot teste les niveaux.** Il cherche un chemin avec la physique du joueur : une course impossible à finir fait échouer les tests.
- **Le site s’ouvre sans réseau.** Un service worker garde les pages déjà vues. Un jeu ouvert une seule fois se rejoue sans réseau, avec toutes ses courses.
- **Rien d’inutile à charger.** Pas de bibliothèque de composants, aucune ressource d’un autre site, une CSP stricte et Trusted Types sur les pages de contenu.

## Démarrer

Il faut le **SDK .NET** de [`global.json`](global.json) et **Node.js 26** ou plus. La construction de .NET installe et empaquette elle-même les scripts.

```sh
dotnet run --project src/JeremyEtu/JeremyEtu.csproj
```

Le site répond sur http://localhost:5191, et la description de son API sur http://localhost:5191/scalar.

Les tests :

```sh
dotnet test --solution JeremyEtu.slnx
npm --prefix src/JeremyEtu.Client run test:coverage
npm --prefix src/JeremyEtu.Client run test:browser
```

Tous les contrôles de la CI sont dans [Maintenance](docs/maintenance.md#contrôles).

## Structure

```text
src/
├── JeremyEtu/              Le serveur
│   ├── Components/         Les pages (Pages/), leur cadre (Layout/), et les dessins écrits d’avance (Drawings/)
│   ├── Contracts/          Ce que le serveur et le navigateur s’échangent
│   ├── Features/           Journey, Levels, Presence, Races (rejeu des courses), Scores
│   ├── Infrastructure/     HTTP (en-têtes, caches, service worker), EF Core et SQLite
│   └── App_Data/           Les courses et les paysages, en JSON
└── JeremyEtu.Client/       Ce qui tourne dans le navigateur
    ├── Islands/            Les trois îlots Blazor : Draw/, Immersive/, Journey/
    ├── Scripts/            Le TypeScript : journey/, immersive/, draw/, site/, et une entrée par page dans entries/
    ├── Styles/             Une feuille par page, et les polices
    ├── tests/              Les tests des scripts (node --test), et du site dans trois navigateurs (Playwright)
    └── tools/              Construction, dessins des pages et contrôles
tests/                      Les tests du serveur et des îlots (xUnit, bUnit)
benchmarks/                 Les mesures du serveur (BenchmarkDotNet)
docs/                       Jeux, déploiement, maintenance
AGENTS.md                   Les règles du dépôt, pour les assistants de code
```

Horizons s’appelle `journey` dans le code et dans son adresse, l’Atelier `draw`.

---

<div align="center">

© 2026 [Jérémy Boulet](https://fr.linkedin.com/in/jeremy-boulet) · [GitHub](https://github.com/jeremy4gaming)

</div>
