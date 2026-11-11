# Configuration et maintien à jour

Retour au [README](../README.md).

## Versions

- .NET / ASP.NET Core 11.0.0, SDK 11.0.100
- C# 15, nullable et analyseurs .NET 11 activés
- Blazor Web App en Interactive Auto (serveur au premier chargement, WebAssembly après mise en cache)
- Blazor WebAssembly
- MudBlazor 9.12.0
- Three.js 0.187.0 (WebGL, WebGPU et TSL sur la même version). `WebGPURenderer` (repli WebGL2
  automatique) pour toutes les pages 3D : Horizons, Echo, Immersive et Draw. Les
  matériaux et le post-traitement d'Echo sont écrits en TSL (`RenderPipeline`, bloom, étalonnage,
  tilt-shift) ; il n'y a plus de GLSL ni de `onBeforeCompile` dans le code
- SignalR JavaScript 11.0.0
- TypeScript 7.0.2, Vite 8.3.8, Oxlint 1.93.0 (+ oxlint-tsgolint 7.0.2006), Prettier 3.10.0, Stylelint 18.0.0
  (+ stylelint-config-recommended 19.0.0), Node.js 26+
- Scalar.AspNetCore 2.20.0, bUnit 2.15.2, xunit.v3.mtp-v2 4.0.3, Microsoft.Testing.Extensions.CodeCoverage 18.12.0

Versions lues dans `Directory.Packages.props` et `package.json` le **11 novembre 2026**.
Migration vers .NET 11 (SDK 11.0.100, C# 15) effectuée le même jour.

## Détails

- `global.json` sélectionne le SDK 11.0.100 ou un correctif ultérieur de sa bande 11.0.1xx,
  sans autoriser les préversions, et active le runner Microsoft.Testing.Platform.
- `Directory.Build.props` partage `net11.0`, C# 15, nullable, les analyseurs et les avertissements
  traités comme erreurs entre les trois projets. `Directory.Build.targets` exige un runtime
  .NET / ASP.NET Core **11.0.0 minimum**, au lieu de démarrer silencieusement sur un ancien correctif.
- `Directory.Packages.props` centralise les versions NuGet. Les `packages.lock.json` et
  `package-lock.json` verrouillent les résolutions ; la CI restaure NuGet en mode verrouillé.
- Le TypeScript des jeux vit dans `Client/Scripts/` (fichiers `.ts`) et est empaqueté par **Vite** (`npm run build`) vers
  `wwwroot/dist/` : un bundle par page (`journey`, `echo`, `immersive`, `draw`, `echo-standalone`) et des
  chunks à empreinte pour le code partagé. Three.js et SignalR (versions exactes du `package.json`) sont
  embarqués dans les bundles : plus de CDN, plus d'import map de dépendances, plus d'outil de versions maison.
  Le build .NET du Client lance `npm run build` automatiquement (`npm ci` si `node_modules` manque ;
  `-p:SkipScriptBuild=true` pour l'ignorer). `wwwroot/dist/` est généré et ignoré par Git.
- `npm run typecheck` exécute TypeScript en mode `strict` sur tous les scripts (`tsconfig.json`) puis sur les tests,
  `tools/` et `vite.config.ts` (`tsconfig.node.json`, types Node). Les scripts hôte (`Scripts/host/`) sont bundlés par Vite
  dans `wwwroot/dist/` comme les autres entrées. Aucune erreur n'est masquée :
  `tests/tooling/typecheck.test.ts` refuse `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck` et tout `.js` sous `Scripts/`.
  La syntaxe est limitée au TypeScript « effaçable » (`erasableSyntaxOnly` : pas d'`enum` ni de `namespace`) car les
  tests Node exécutent directement les `.ts` par suppression de types. Les imports de types utilisent `import type`.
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

Après une mise à jour npm, relancer `npm run build`, `npm run typecheck` et les tests.
Après une mise à jour NuGet, régénérer les verrous avec
`dotnet restore MudBlazorWebAppJeremyEtu.slnx --force-evaluate`, puis exécuter les validations ci-dessous.

## Validation complète

```sh
dotnet restore MudBlazorWebAppJeremyEtu.slnx --locked-mode
dotnet build MudBlazorWebAppJeremyEtu.slnx -c Release --no-restore
dotnet test --solution MudBlazorWebAppJeremyEtu.slnx -c Release --no-build
# couverture (Cobertura) : ajouter --coverage --coverage-output-format cobertura
dotnet format MudBlazorWebAppJeremyEtu.slnx --verify-no-changes --no-restore
npm --prefix src/MudBlazorWebAppJeremyEtu.Client ci --ignore-scripts
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run lint
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:stack
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:journey
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:echo
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:draw
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:immersive
npm --prefix src/MudBlazorWebAppJeremyEtu.Client audit
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run check:updates
```

## Notes de version

- **three.js 0.187.0** est adopté. Les erreurs de validation WebGPU (texture `output` lue et écrite
  dans la même passe) venaient du préchauffage de Horizons, qui forçait la cible de rendu de la
  passe de scène pendant `compileAsync()`. Depuis la r187, `compileAsync()` partage ses shaders avec
  la passe de scène : `Render.ts` ne touche plus à la cible du renderer. Après chaque montée de
  version, retester Horizons avec la console ouverte (aucun avertissement attendu).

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
