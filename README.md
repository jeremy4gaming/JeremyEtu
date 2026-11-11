<div align="center">

<img src="src/MudBlazorWebAppJeremyEtu/wwwroot/favicon.svg" alt="Jeremy Lab" width="84" height="84" />

# Jeremy Lab

**Jeux et outils web en Blazor et Three.js.**

[![CI](https://img.shields.io/github/actions/workflow/status/jeremy4gaming/JeremyEtu/ci.yml?branch=develop&style=flat-square&label=CI)](https://github.com/jeremy4gaming/JeremyEtu/actions/workflows/ci.yml)
![.NET 11](https://img.shields.io/badge/.NET-11-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![Blazor](https://img.shields.io/badge/Blazor-Interactive%20Auto-512BD4?style=flat-square&logo=blazor&logoColor=white)
![MudBlazor](https://img.shields.io/badge/MudBlazor-9.12.0-594AE2?style=flat-square)
![Three.js](https://img.shields.io/badge/Three.js-0.187.0-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Azure](https://img.shields.io/badge/Azure-App%20Service-0078D4?style=flat-square&logo=microsoftazure&logoColor=white)

[**Voir le site en ligne**](https://jeremyetu.azurewebsites.net/) ·
[Jeux](docs/jeux.md) ·
[Déploiement](docs/deploiement.md) ·
[Maintenance](docs/maintenance.md)

<a href="https://jeremyetu.azurewebsites.net/"><img src="docs/images/accueil.jpg" alt="Page d'accueil de Jeremy Lab" width="880" /></a>

</div>

---

## Aperçu

Jeremy Lab est un site personnel qui rassemble trois jeux jouables dans le navigateur et un atelier de
dessin technique, dans une seule application Blazor : navigation sans rechargement, thème clair et sombre,
rendu côté serveur au premier affichage puis WebAssembly.

L'interface s'inspire de la précision des outils desktop : surfaces sobres, bordures fines, typographie
Inter et Geist Mono, animations d'entrée jouées une seule fois. Aucune police, image ou feuille de style
tierce n'est copiée.

<table>
  <tr>
    <td width="50%"><img src="docs/images/horizons.jpg" alt="Horizons" /><br /><sub><b>Horizons</b> — glisse en 3D dans un désert de dunes (WebGPU)</sub></td>
    <td width="50%"><img src="docs/images/echo.jpg" alt="Echo" /><br /><sub><b>Echo</b> — galerie de tableaux jouables</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/immersive.jpg" alt="Immersive" /><br /><sub><b>Immersive</b> — course multijoueur en temps réel (SignalR)</sub></td>
    <td width="50%"><img src="docs/images/jeux.jpg" alt="Page Jeux" /><br /><sub><b>Jeux</b> — la page qui les rassemble</sub></td>
  </tr>
</table>

## Pages

| Route | Contenu |
| --- | --- |
| `/` | Accueil : présentation, jeux et projets |
| `/jeux` | Horizons, Immersive et Echo |
| `/journey` · `/immersive` · `/echo` | Les trois jeux ([détails](docs/jeux.md)) |
| `/projets` · `/draw` | Projets non-jeux : atelier de dessin technique |
| `/a-propos` · `/contact` | Présentation, LinkedIn et GitHub |
| `/mentions-legales` | Informations légales |
| `/demo` | Catalogue interne des composants (non indexé, absent de la navigation) |

## Stack

| | |
| --- | --- |
| **Application** | .NET 11, C# 15, Blazor Web App en Interactive Auto (serveur puis WebAssembly) |
| **Interface** | MudBlazor 9.12.0, CSS maison (jetons, thèmes, animations), polices auto-hébergées |
| **3D** | Three.js 0.187.0 : WebGL, WebGPU et TSL |
| **Temps réel** | SignalR 11.0.0 (multijoueur d'Immersive) |
| **Front** | TypeScript 7.0.2, Vite 8.3.8, Node.js 26+ |
| **API** | EF Core + SQLite 11.0.0, ASP.NET Core Identity, Scalar 2.20.0 |
| **Qualité** | xUnit v3 4.0.3, bUnit 2.15.2, `node --test`, Oxlint 1.93.0, Prettier 3.10.0, Stylelint 18.0.0, `dotnet format`, analyseurs .NET |
| **Hébergement** | Azure App Service (Windows, 64 bits, .NET 11), déploiement par Zip Deploy |

Les versions sont épinglées et vérifiées contre les registres officiels : voir [Maintenance](docs/maintenance.md).

## Démarrage rapide

Prérequis : **SDK .NET 11.0.100** (ou correctif compatible, voir `global.json`) et **Node.js 26+** pour les outils JavaScript.

```sh
# Application complète (serveur + client)
dotnet run --project src/MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj
```

Le site est alors disponible sur http://localhost:5191. Pour le client WebAssembly seul :

```sh
dotnet run --project src/MudBlazorWebAppJeremyEtu.Client/MudBlazorWebAppJeremyEtu.Client.csproj
```

### Tests et contrôles

```sh
dotnet test --solution MudBlazorWebAppJeremyEtu.slnx
npm --prefix src/MudBlazorWebAppJeremyEtu.Client ci --ignore-scripts
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run lint        # aussi lint:css, lint:razor, format:check, typecheck
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:journey   # aussi test:echo, test:draw, test:immersive, test:stack
```

Le certificat HTTPS de développement s'approuve avec `dotnet dev-certs https --trust` si besoin.

## Structure

```text
src/
├── MudBlazorWebAppJeremyEtu/          Serveur : Features/ (Auth, Profiles, Scores, Levels, Journey, Presence) et Infrastructure/ (EF Core + SQLite, HTTP)
└── MudBlazorWebAppJeremyEtu.Client/   Client Blazor WebAssembly
    ├── Pages/                         Pages de contenu ; un dossier par jeu (Journey/, Echo/, Immersive/, Draw/)
    ├── Components/                    Composants réutilisables : PageHeader, ProjectCard, SiteFooter
    ├── Layout/                        MainLayout, NavMenu, EchoLayout
    ├── wwwroot/css/                   Feuilles de style et jetons de thème
    ├── Scripts/                       Moteurs de jeu (Journey, Echo, Immersive), empaquetés par Vite vers wwwroot/dist/
    ├── tests/                         Tests `node --test` par jeu (journey, echo, immersive, draw, tooling)
    └── tools/                         Outils de versions et de vérification
tests/
└── MudBlazorWebAppJeremyEtu.Tests/    Tests serveur, API et stockage isolé
docs/                                  Jeux, déploiement, maintenance, études Echo
```

## Composants réutilisables

Les pages secondaires partagent trois composants (dans `Client/Components`) :

```razor
<PageHeader Kicker="Optionnel" Title="Titre" Intro="Introduction" />

<ProjectCard Href="journey" Title="Horizons" Description="Jeu de glisse en 3D."
             Image="img/previews/horizons" ImageAlt="Aperçu" Cta="Jouer" Tag="Jeu · 3D" />

<SiteFooter />
```

La page `/demo` présente chaque composant, les boutons, surfaces, jetons de couleur et animations avec
leur code.

## Documentation

| Document | Contenu |
| --- | --- |
| [docs/jeux.md](docs/jeux.md) | Horizons et Echo : commandes, niveaux, moteur, limites |
| [docs/deploiement.md](docs/deploiement.md) | Publication Azure, sauvegarde des données, retours d'expérience F1 |
| [docs/maintenance.md](docs/maintenance.md) | Versions, verrous, build Vite, validation complète |
| [docs/echo/](docs/echo) | Références, étapes du jeu, galerie jouable et parité de gameplay d'Echo |

## Déploiement

Le site tourne sur Azure App Service. Un `git push` lance seulement la CI de validation : la publication est un
**Zip Deploy explicite**, précédé d'une sauvegarde de `App_Data` (scores et comptes), qui ne doit jamais
être écrasé. Procédure complète, pièges de l'offre gratuite et vérifications dans
[docs/deploiement.md](docs/deploiement.md).

## Performances

Mesures Lighthouse mobile (simulé) sur une version publiée en Release : **97 à 100** en performance sur
l'accueil et les pages de contenu (hors premier chargement à froid du serveur), **100** en accessibilité,
bonnes pratiques et SEO. Les pages de jeu 3D
sont plus lourdes par nature (détails dans [docs/maintenance.md](docs/maintenance.md)).

---

<div align="center">

© 2026 [Jérémy Boulet](https://fr.linkedin.com/in/jeremy-boulet) · [GitHub](https://github.com/jeremy4gaming)

</div>
