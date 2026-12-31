<div align="center">

<a href="https://jeremyetu.azurewebsites.net/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/banniere-sombre.svg" />
    <img src="docs/images/banniere-clair.svg" alt="Jeremy Lab. Une coupe de dunes, avec un glisseur en plein saut" width="100%" />
  </picture>
</a>

[![CI](https://github.com/jeremy4gaming/JeremyEtu/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/jeremy4gaming/JeremyEtu/actions/workflows/ci.yml)
![.NET 11](https://img.shields.io/badge/.NET-11-512BD4?logo=dotnet&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-WebGPU-000000?logo=threedotjs&logoColor=white)

[**Voir le site**](https://jeremyetu.azurewebsites.net/) ·
[**Sous le capot**](https://jeremyetu.azurewebsites.net/sous-le-capot) ·
[Jeux](docs/jeux.md) ·
[Déploiement](docs/deploiement.md) ·
[Maintenance](docs/maintenance.md)

</div>

Le site de Jérémy Boulet, développeur .NET. Deux jeux et un outil de dessin s’essaient dans le navigateur, et un serveur ASP.NET Core tient le classement,
le direct entre joueurs et les pages. Un troisième jeu, Echo, est fait avec Unity et se télécharge.

## Ce qu’il y a dedans

<table>
  <tr>
    <td width="50%"><img src="docs/images/horizons.jpg" alt="Ysé saute au-dessus des dunes, l’écharpe au vent" /><br /><sub><b>Horizons</b> : un jeu de glisse en 3D, avec Three.js et WebGPU</sub></td>
    <td width="50%"><img src="docs/images/immersive.jpg" alt="Un cube bondit par-dessus une tour de pics, devant deux robots" /><br /><sub><b>Immersive</b> : une course à un bouton, au rythme de la musique, en direct contre les autres joueurs (SignalR) ou contre trois robots</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/atelier.jpg" alt="Une pièce cotée" /><br /><sub><b>Atelier dessin</b> : tracer une pièce, régler ses longueurs et ses angles, l’exporter à l’échelle réelle</sub></td>
    <td width="50%"><img src="docs/images/echo.jpg" alt="Six héros, du squelette au dragon, devant une roue à eau" /><br /><sub><b>Echo</b> : un jeu de combat en arène fait avec Unity, seul ou jusqu’à six, à télécharger sur <a href="https://jeremy4gaming.itch.io/echo">itch.io</a></sub></td>
  </tr>
</table>

## Si tu n’as que cinq minutes

| À lire | Pourquoi |
| --- | --- |
| [`RaceReplay.cs`](src/JeremyEtu/Features/Immersive/RaceReplay.cs) | Le serveur rejoue une course en C#, avec le même résultat que le jeu en TypeScript |
| [`search.ts`](src/JeremyEtu.Client/Scripts/immersive/search.ts) | Le robot qui cherche un chemin, et qui prouve que chaque course est faisable |
| [`clock.ts`](src/JeremyEtu.Client/Scripts/immersive/clock.ts) | Le pas fixe : les mêmes appuis donnent la même partie, de 30 à 240 Hz |
| [`model-surfaces.ts`](src/JeremyEtu.Client/Scripts/journey/model-surfaces.ts) | Les matières des modèles 3D, calculées au lieu d’être téléchargées |
| [`ContentPageTests.cs`](tests/JeremyEtu.Tests/ContentPageTests.cs) | Le test qui ouvre chaque page et suit chaque lien |
| [`deploy.cs`](tools/deploy.cs) | La mise en ligne en une commande, qui copie la base avant de toucher à quoi que ce soit |

Pour voir ces idées tourner plutôt que les lire, la page [Sous le capot](https://jeremyetu.azurewebsites.net/sous-le-capot) les fait essayer sur place.

## Comment un score est vérifié

```mermaid
sequenceDiagram
    participant J as Le jeu (TypeScript)
    participant S as Le serveur (C#35;)
    participant B as SQLite
    J->>J: Joue la course par pas égaux
    J->>S: Les moments où le bouton a bougé
    S->>S: Rejoue la course avec les mêmes calculs
    S->>B: Garde le résultat qu’il a trouvé lui-même
    S-->>J: Le vrai pourcentage
```

Le navigateur n’annonce jamais son score. Un test rejoue 54 parties dans les deux langages et compare les résultats au dernier chiffre près. La limite est
connue : le serveur sait qu’une course est possible, pas qui l’a jouée.

## Ce qui se mesure

| Première visite | Avant | Aujourd’hui |
| --- | --- | --- |
| La page Projets | 2 526 Ko | **182 Ko** |
| L’accueil, avant de descendre jusqu’au film | 3 084 Ko | **217 Ko** |
| Horizons, le jeu en 3D | 7 450 Ko | **2 044 Ko** |

- Plus de 800 tests à chaque envoi de code, dans Chrome, Firefox et le moteur de Safari, avec les règles d’accessibilité d’axe.
- Au moins 90 % du code du serveur et 88 % des scripts sont couverts, sinon la CI refuse.
- Le site tourne sur l’offre gratuite d’Azure. C’est une contrainte utile : une seule machine, peu de mémoire, un envoi limité par jour.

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
git clone --filter=blob:none https://github.com/jeremy4gaming/JeremyEtu.git
cd JeremyEtu
dotnet run --project src/JeremyEtu/JeremyEtu.csproj
```

Le site répond sur http://localhost:5191, et la description de son API sur http://localhost:5191/scalar. L’option `--filter` évite de télécharger les
anciennes textures, qui pèsent 800 Mo dans l’historique.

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

## À savoir

- **L’IA m’aide à écrire le code.** Je choisis ce qui se fait, j’essaie le résultat, et rien ne part en ligne sans passer les contrôles.
  [`AGENTS.md`](AGENTS.md) donne les règles que les assistants suivent ici.
- **Le code se lit et s’étudie librement.** Pour le réutiliser, écris-moi d’abord. Les polices et les instruments gardent leur propre licence, citée dans les
  [mentions légales](https://jeremyetu.azurewebsites.net/mentions-legales).

---

<div align="center">

© 2026 Jérémy Boulet · [LinkedIn](https://fr.linkedin.com/in/jeremy-boulet) · [itch.io](https://jeremy4gaming.itch.io)

</div>
