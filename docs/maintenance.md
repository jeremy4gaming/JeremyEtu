# Maintenance

Retour au [README](../README.md).

## Mettre à jour les dépendances

Les versions ne sont écrites qu’à trois endroits :

| Fichier | Ce qu’il fixe |
| --- | --- |
| `global.json` | le SDK .NET |
| `Directory.Packages.props` | les paquets NuGet, et la version d’ASP.NET Core sans laquelle le site ne démarre pas |
| `package.json` du projet Client | les paquets npm, en versions exactes |

Dependabot propose les mises à jour chaque semaine. Il ignore les versions majeures des paquets `Microsoft.AspNetCore.*` : elles se montent à la main.

**.NET**

1. Changer `global.json`, puis `AspNetCoreVersion` et `EntityFrameworkCoreVersion` dans `Directory.Packages.props`.
2. Réécrire les verrous : `dotnet restore JeremyEtu.slnx --force-evaluate`.
3. Lancer les [contrôles](#contrôles). La [mise en ligne](deploiement.md#publier) attendra qu’Azure ait cette version : le script le vérifie.

**npm**

1. `npm --prefix src/JeremyEtu.Client install --save-exact <paquet>@<version>`
2. Lancer les contrôles.
3. Après une mise à jour de Three.js, jouer aux deux jeux avec la console ouverte : elle doit rester vide.

## Contrôles

Ceux de la CI (`.github/workflows/ci.yml`), à lancer depuis la racine :

```sh
CLIENT=src/JeremyEtu.Client
git diff --check "$(git hash-object -t tree /dev/null)"

npm --prefix $CLIENT ci --ignore-scripts
npm --prefix $CLIENT run lint
npm --prefix $CLIENT run lint:css
npm --prefix $CLIENT run format:check
npm --prefix $CLIENT run typecheck
npm --prefix $CLIENT run test:coverage
npm --prefix $CLIENT audit

dotnet restore JeremyEtu.slnx --locked-mode
dotnet build JeremyEtu.slnx -c Release --no-restore
dotnet test --solution JeremyEtu.slnx -c Release --no-build
dotnet format JeremyEtu.slnx --verify-no-changes --no-restore

npm --prefix $CLIENT run test:browser
```

`git diff --check` cherche les espaces en trop, dans les pages Razor surtout : aucun outil ne les met en forme.

`test:coverage` lance tous les tests des scripts. Une partie seulement, depuis le projet Client : `npm test -- "tests/journey/**/*.test.ts"`.

`test:browser` publie le site, puis l’ouvre dans Chrome, Firefox et le moteur de Safari : chaque page à 320 et 1 440 pixels, en clair et en sombre, avec les
règles d’accessibilité d’axe. Il joue aussi à chaque jeu, seul puis à deux, dessine dans l’Atelier et fait une course sans réseau. Une erreur dans la console
suffit à le faire échouer. La première fois, installer les deux autres navigateurs : `npx playwright install firefox webkit`, dans le projet Client. La CI n’a
pas de carte graphique : seul Chrome y joue aux jeux.

La CI refuse aussi une couverture sous 88 % pour les scripts et 90 % pour le serveur (`tools/coverage-floor.cs`), un modèle EF Core sans sa migration, et un
script de mise en ligne qui ne compile plus.

## Ce qui se modifie ensemble

Presque tous ces oublis font échouer un test, mais mieux vaut les connaître avant.

| Ce qui change | Ce qu’il faut faire avec |
| --- | --- |
| Une règle d’Immersive | `gameplay.ts` et `RaceReplay.cs`, dans le même ordre d’opérations, puis `npm run courses:write`, `races:write` et `draw` |
| Une course ou une chanson d’Immersive | `scores.ts` et `songs.ts`, mesure pour mesure, puis les trois mêmes commandes |
| Un dessin de l’accueil, d’À propos ou de « Sous le capot » | `npm run draw` : il écrit `Components/Drawings/`, que les pages montrent avant tout script |
| Une page en plus | `sitemap.xml`, `SiteLinks.razor` et la liste de `ContentPageTests` |
| Un code cité par « Sous le capot » | le début de l’extrait dans `Hood.razor`, et le fichier dans le projet serveur s’il change de place |
| Un message entre Horizons et sa page | les types de `Islands/Journey/Models/`, puis `npm run messages:write` : `tests/shared/journey/` a un exemple de chacun |
| Un message du multijoueur | `Features/Presence/` et `Scripts/shared/presence-hub.ts`, nom pour nom, et `GameJsonContext`, qui n’accepte que les types déclarés |
| Une page qui a besoin de Blazor | l’attribut `[Island(...)]` : sans lui, ni Blazor ni la CSP qui l’autorise |
| Les images de partage, `wwwroot/share/` | 1 200 × 630 pixels, un nom par page (`Image` de `PageHead`) |
| L’allure d’un jeu | son film sur l’accueil (`wwwroot/video/`), ses images (`wwwroot/img/`), celle du partage et celle du README |
| Un projet sur l’accueil | sa carte dans `Home.razor` et son repère dans `relief/landmarks.ts`, dans le même ordre, puis `npm run draw` |
| Les modèles 3D | `tools/build_journey_assets.py` |
| Un instrument d’Horizons | `music/desks.ts` et `tools/bank/desks.ts`, puis `npm run bank:write -- <dossier>` : il télécharge les originaux dans ce dossier (300 Mo) et réécrit `music/bank/`, avec ffmpeg |

## Ce qui peut surprendre

- **Les styles et les scripts en ligne sont refusés**, comme toute ressource d’un autre site. Les règles sont dans `Infrastructure/Http/SecurityHeaders.cs`, et
  la console du navigateur dit ce qui a été bloqué.
- **Le client n’a pas de culture française en Release.** Les données de langue pèsent 150 Ko : les nombres s’écrivent avec `FrenchNumbers`.
- **Le TypeScript n’a ni `enum` ni `namespace`.** Les tests exécutent les fichiers `.ts` tels quels, avec Node, qui ne sait que retirer les types.
- **Une page peut tourner à deux endroits.** À la première visite, les jeux et l’Atelier s’exécutent sur le serveur. Un appel au navigateur peut donc échouer si
  la connexion se coupe : tous passent par `Interop/`, qui rend une valeur au lieu d’une exception.
- **Le service worker ne sert ses copies que sans réseau.** Chaque révision du site a les siennes. En développement, il ne garde aucun fichier.
- **`wwwroot/dist/` est généré** par `tools/build.ts` pendant la construction de .NET, et ignoré par Git. `-p:SkipScriptBuild=true` saute cette étape.

## Mesures

Toujours sur une version publiée, avec `ASPNETCORE_ENVIRONMENT=Production` : en développement, rien n’est compressé ni gardé en cache.

Poids d’une première visite, mesuré fin décembre 2026, fichiers compressés :

| Accueil | Echo | Sous le capot | À propos | Atelier | Immersive | Horizons |
| --- | --- | --- | --- | --- | --- | --- |
| 149 Ko, 1 150 Ko avec les deux films | 292 Ko | 103 Ko | 72 Ko | 1 324 Ko | 1 510 Ko | 2 021 Ko |

L’orchestre d’Horizons, 4 000 Ko de plus, ne se charge qu’au premier appui, et seulement si le son est activé.

En quittant un jeu ou l’Atelier pour la première fois, le navigateur prend encore 560 Ko : le moteur .NET, que Blazor laisse sinon pour la deuxième visite
(`NextVisit` dans `AssetUrls.cs`). La deuxième visite ne télécharge alors plus rien.
