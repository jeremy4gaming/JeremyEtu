<div align="center">

<img src="src/JeremyEtu/wwwroot/favicon.svg" alt="" width="84" height="84" />

# Jeremy Lab

**Le site de Jérémy Boulet, développeur .NET : deux jeux et un outil qui s’essaient dans le navigateur, et Echo, un jeu Unity à télécharger.**

[![CI](https://github.com/jeremy4gaming/JeremyEtu/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/jeremy4gaming/JeremyEtu/actions/workflows/ci.yml)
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
    <td width="50%"><img src="docs/images/immersive.jpg" alt="Un cube bondit par-dessus une tour de pics, devant deux robots" /><br /><sub><b>Immersive</b> : une course à un bouton, au rythme de la musique, en direct contre les autres joueurs (SignalR) ou contre trois robots</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/atelier.jpg" alt="Une pièce cotée" /><br /><sub><b>Atelier dessin</b> : tracer une pièce, régler ses longueurs et ses angles, l’exporter à l’échelle réelle</sub></td>
    <td width="50%"><img src="docs/images/echo.jpg" alt="Six héros, du squelette au dragon, devant une roue à eau" /><br /><sub><b>Echo</b> : un jeu de combat en arène fait avec Unity, seul ou jusqu’à six, à télécharger sur <a href="https://jeremy4gaming.itch.io/echo">itch.io</a></sub></td>
  </tr>
</table>

La page [`/sous-le-capot`](https://jeremyetu.azurewebsites.net/sous-le-capot) suit une course d’Immersive de bout en bout, avec le vrai code du jeu :
un robot la cherche, six écrans la jouent, le serveur la vérifie.

## Les choix techniques

- **Du HTML pour lire, Blazor pour jouer.** Le serveur écrit les pages de contenu, sans Blazor ni WebAssembly dans le navigateur. Les deux jeux et
  l’Atelier sont trois îlots `InteractiveAuto` : la première visite tourne sur le serveur, les suivantes en WebAssembly.
- **Le serveur rejoue les courses.** Pour classer un score, le navigateur envoie les moments où le bouton a bougé, jamais le résultat. Le serveur rejoue la
  course en C#, avec les mêmes calculs que le jeu en TypeScript. Un test compare les deux au dernier chiffre près.
- **Des pas toujours égaux.** Les deux jeux avancent par pas de même durée, quel que soit l’écran. Dans Immersive, un appui compte aussi au moment exact où
  il a eu lieu : les mêmes appuis donnent la même partie, de 30 à 240 Hz.
- **Une course s’écrit comme une chanson.** Une partition par course, un signe par demi-temps, qui suit sa musique mesure pour mesure. Les 18 chansons sont du
  code elles aussi : le navigateur les calcule, sans aucun fichier audio.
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
npm --prefix src/JeremyEtu.Client test
npm --prefix src/JeremyEtu.Client run test:browser
```

Tous les contrôles de la CI sont dans [Maintenance](docs/maintenance.md#contrôles).

## Structure

```text
src/
├── JeremyEtu/              Le serveur
│   ├── Components/         Les pages (Pages/), leur cadre (Layout/), et les dessins écrits d’avance (Drawings/)
│   ├── Features/           Ce que fait le serveur : Immersive/, Journey/, Presence/ (qui joue en ce moment)
│   ├── Infrastructure/     HTTP (en-têtes, caches, service worker), EF Core et SQLite
│   └── App_Data/levels/    Les courses et les paysages, en JSON
└── JeremyEtu.Client/       Ce qui tourne dans le navigateur
    ├── Islands/            Les trois îlots Blazor : Draw/, Immersive/, Journey/
    ├── Scripts/            Le TypeScript : journey/, immersive/, draw/, site/, et une entrée par page dans entries/
    ├── Styles/             Une feuille par page, celle d’Horizons par écran dans journey/, et les polices
    ├── tests/              Les tests des scripts (node --test), et du site dans trois navigateurs (Playwright)
    └── tools/              Construction, partitions des courses, dessins des pages et modèles 3D
tests/                      Les tests du serveur et des îlots (xUnit, bUnit)
benchmarks/                 Les mesures du serveur (BenchmarkDotNet)
tools/                      La mise en ligne, et la couverture que la CI exige
docs/                       Jeux, déploiement, maintenance
AGENTS.md                   Les règles du dépôt, pour les assistants de code
```

Horizons s’appelle `journey` dans le code et dans son adresse, l’Atelier `draw`.

---

<div align="center">

© 2026 [Jérémy Boulet](https://fr.linkedin.com/in/jeremy-boulet) · [GitHub](https://github.com/jeremy4gaming)

</div>
