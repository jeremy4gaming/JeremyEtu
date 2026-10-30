# Configuration et maintien à jour

Retour au [README](../README.md).

## Versions

- .NET / ASP.NET Core 10.0.12, SDK 10.0.403
- C# 14, nullable et analyseurs .NET 10 activés
- Blazor Web App en Interactive Auto (serveur au premier chargement, WebAssembly après mise en cache)
- Blazor WebAssembly
- MudBlazor 9.12.0
- Three.js 0.186.1 (WebGL, WebGPU et TSL sur la même version)
- SignalR JavaScript 10.0.11
- Oxlint 1.90.0 pour le lint JavaScript natif

Versions stables vérifiées auprès de Microsoft, NuGet et npm le **1er octobre 2026**.
Les préversions de .NET 11 / C# 15 ne sont pas utilisées.

## Détails

- `global.json` sélectionne le SDK 10.0.403 ou un correctif ultérieur de sa bande 10.0.4xx,
  sans autoriser les préversions, et active le runner Microsoft.Testing.Platform de .NET 10.
- `Directory.Build.props` partage `net10.0`, C# 14, nullable, les analyseurs et les avertissements
  traités comme erreurs entre les trois projets. `Directory.Build.targets` exige un runtime
  .NET / ASP.NET Core **10.0.12 minimum**, au lieu de démarrer silencieusement sur un ancien correctif.
- `Directory.Packages.props` centralise les versions NuGet. Les `packages.lock.json` et
  `package-lock.json` verrouillent les résolutions ; la CI restaure NuGet en mode verrouillé.
- Les versions Three.js et SignalR viennent uniquement du `package.json` du Client.
  `npm run versions:browser` génère `wwwroot/importmap.json` (embarqué par le serveur) et
  l'import map du client autonome. `npm run test:stack` détecte les divergences entre ces fichiers.
- Le serveur utilise `MapStaticAssets`, `@Assets` et le composant `ImportMap` de Blazor :
  empreintes de contenu, ETags, préchargement du framework et compression statique Brotli/Gzip.
  Les anciens middlewares qui contournaient ces optimisations ont été retirés.
- Le client utilise le trimming **partiel recommandé par Blazor**, avec analyse activée.
  Le contrat JSON Immersive possède des métadonnées générées à la compilation. Le trimming complet
  n'est pas pris en charge par Blazor ; l'AOT n'est pas activé arbitrairement, car les calculs du jeu
  sont en JavaScript et son surcoût de téléchargement doit être mesuré avant adoption.
- Les pages serveur d'erreur restent en SSR ; les 404 utilisent `Router.NotFoundPage` et la
  réexécution avec une portée dédiée de .NET 10, sans transformer les réponses API en HTML.
- `.github/workflows/ci.yml` vérifie compilation, formatage, lint, audit npm et publication de contrôle.
  Les tests ne sont **pas** exécutés en CI : les lancer en local (voir ci-dessous). Un contrôle hebdomadaire `npm run check:updates` compare les versions aux registres officiels.
  Dependabot propose des mises à jour, qui restent à valider avant fusion.
- `npm run lint` utilise **uniquement Oxlint**, avec les règles portées et ses contrôles de
  correction. ESLint et ses dépendances ont été retirés. Les règles `no-undef` et
  `no-useless-assignment`, encore classées *nursery* par Oxlint, sont activées individuellement
  et vérifiées par des tests de régression sur de vrais fichiers fautifs. Aucun plugin JavaScript
  alpha ni ensemble expérimental complet n'est activé. Le parseur ES modules impose déjà le
  mode strict pour les arguments dupliqués et l'octal ancien.

Après une mise à jour npm, régénérer les import maps avec `npm run versions:browser`.
Après une mise à jour NuGet, régénérer les verrous avec
`dotnet restore MudBlazorWebAppJeremyEtu.sln --force-evaluate`, puis exécuter les validations ci-dessous.

## Validation complète

```sh
dotnet restore MudBlazorWebAppJeremyEtu.sln --locked-mode
dotnet build MudBlazorWebAppJeremyEtu.sln -c Release --no-restore
dotnet test --solution MudBlazorWebAppJeremyEtu.sln -c Release --no-build
dotnet format MudBlazorWebAppJeremyEtu.sln --verify-no-changes --no-restore
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client ci --ignore-scripts
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run lint
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:stack
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:journey
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:echo
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:draw
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:immersive
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client audit
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run check:updates
```

## Notes de version

- **three.js 0.187.0** n'est pas adopté : il provoque des erreurs de validation WebGPU en continu
  dans Horizons (texture `output` lue et écrite dans la même passe). Rester sur 0.186.1 jusqu'à
  une version corrigée, puis retester Horizons avec la console ouverte.

## Performances (Lighthouse mobile simulé, version Release)

| Page | Performance | Remarque |
| --- | --- | --- |
| Accueil, Jeux, Projets, À propos, Contact | 97 à 100 | accessibilité, bonnes pratiques et SEO à 100 |
| Draw | 71 | rendu 3D |
| Horizons (`/journey`) | 68 | blocage du thread principal d'environ 0,9 s |
| Immersive | 45 | chargement de SignalR et de Blazor |
| Echo | 33 | préparation de la scène 3D (`WorldView.js`) |

Ces mesures viennent d'un Chrome sans carte graphique (rendu logiciel) et d'un CPU bridé 4×. Sur un poste
normal, les tâches longues des quatre jeux restent sous 200 ms. Les décalages de mise en page (CLS) des
jeux ont été corrigés ; il reste à mesurer sur un vrai téléphone.

Mesures utiles : `npx lighthouse <url> --only-categories=performance` sur une version publiée, avec
`GameToken__SigningKey` défini et `ASPNETCORE_ENVIRONMENT=Production`.
