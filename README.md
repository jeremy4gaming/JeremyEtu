# JeremyEtu

Application web construite avec Blazor Web App, MudBlazor et Three.js. Le dépôt contient une partie serveur qui héberge l'application et un client WebAssembly qui gère l'interface, la navigation et les expériences interactives.

## Aperçu

Le projet sert de base à un site personnel et expérimental. Il combine une page d'accueil, des vues Blazor classiques et des pages plus immersives comme le dessin et la scène Three.js.

## Technologies

- .NET / ASP.NET Core 10.0.12, SDK 10.0.401
- C# 14, nullable et analyseurs .NET 10 activés
- Blazor Web App en Interactive Auto (serveur au premier chargement, WebAssembly après mise en cache)
- Blazor WebAssembly
- MudBlazor 9.11.0
- Three.js 0.186.1 (WebGL, WebGPU et TSL sur la même version)
- SignalR JavaScript 10.0.11
- Oxlint 1.86.0 pour le lint JavaScript natif

Versions stables vérifiées auprès de Microsoft, NuGet et npm le **1er octobre 2026**.
Les préversions de .NET 11 / C# 15 ne sont pas utilisées.

## Configuration et maintien à jour

- `global.json` sélectionne le SDK 10.0.401 ou un correctif ultérieur de sa bande 10.0.4xx,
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
- `.github/workflows/ci.yml` vérifie compilation, tests, formatage, lint, audits et publication.
  Un contrôle hebdomadaire `npm run check:updates` compare les versions aux registres officiels.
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

## Horizons — nouveau jeu de glisse

La page `/journey` propose un jeu indépendant d'Immersive : cinq paysages à biomes distincts,
relief en 3D généré et recyclé au fil de la course, figures aériennes, éclats et présence des autres voyageurs en temps réel.
La V1 reste accessible sur `/immersive`.

- Sur ordinateur : maintenez `Espace` (ou cliquez sur le paysage) pour préparer le saut,
  relâchez pour décoller, puis maintenez en l'air pour effectuer une rotation.
- Sur téléphone : mêmes gestes avec le bouton **Sauter** ou en touchant le paysage.
- Le record de distance par biome est conservé dans le navigateur, sans compte.
- Le projet serveur charge les niveaux via `/api/journey/levels` et active le multijoueur.
  Lancé seul, le projet Client charge les cinq mêmes fichiers depuis `/journey-levels/` et fonctionne en solo.
  Les fichiers du Client sous `wwwroot/journey-levels/` doivent rester identiques aux fichiers
  `App_Data/journey-levels/` du serveur ; `npm run test:journey` vérifie cette correspondance.
- Le pipeline graphique est organisé sous `wwwroot/js/journey/` et `wwwroot/shaders/journey/` :
  shaders procéduraux séparés pour le sable, le ciel et la poussière, avec paramètres partagés
  pour la lumière et le cycle jour/nuit. La touche <code>`</code> ouvre le panneau local de réglage artistique.
- Les chunks du terrain sont générés autour du joueur puis libérés après son passage, afin de
  conserver une utilisation mémoire bornée pendant les longues sessions.
- Le rendu suit la fréquence de l'écran via `requestAnimationFrame` (60, 90, 120 Hz selon l'appareil),
  avec une physique indépendante à pas fixe de 120 Hz. La résolution interne s'adapte à la
  fréquence mesurée et à la puissance disponible, sans limiter artificiellement les images à 60 i/s.
- Le profil des dunes (`Terrain.js`) et l'adaptation de résolution (`RenderQuality.js`) sont
  indépendants de Three.js et vérifiés avec `npm run test:journey` depuis le projet Client.
  En développement, `/journey?debug` expose `window.__JOURNEY_DIAGNOSTICS__.snapshot()`
  (distance, FPS observés, chunks, draw calls, triangles, géométries et textures).

Ces contrôles reprennent les principes de séparation des systèmes, simulation déterministe et
QA navigateur de [threejs-game-skills](https://github.com/majidmanzarpour/threejs-game-skills),
adaptés à l'hébergement Blazor existant. Le compteur de FPS du navigateur est une mesure sur
l'appareil testé, pas une garantie de performances sur tous les smartphones.
- Chaque niveau V2 est un fichier JSON dans `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/App_Data/journey-levels/`.
  Les points `terrain` (`x`, `y`) définissent le profil continu du sol ; les positions de
  `pickups` sont relatives au sol. Le relief et les éclats se répètent de manière continue
  au-delà de `length` : le début et la fin du terrain doivent se rejoindre sans cassure.
  Leurs couleurs et le biome sont définis dans le même fichier.
  Ajoutez un fichier avec un `id` unique composé de lettres minuscules, chiffres et tirets ;
  il sera disponible à la prochaine publication. Aucun éditeur de niveaux n'est exposé.

## Fonctionnalités

### Échos — Journey Next, jeu de plateforme indépendant

La page **`/journey-next`** ouvre une **galerie jouable** : on y marche jusqu'à trois tableaux,
 puis on **saute dans une peinture** pour entrer dans son long parcours (plusieurs minutes chacun).
 Les autres expériences (dérive infinie, récit, courses rythmées) restent jouables par adresse directe. Horizons reste sur `/journey`,
sans remplacement de ses systèmes, niveaux ou sauvegardes.

- Moteur de plateforme réel à 120 Hz : course, saut variable, plané, rebond au mur, **course sur les parois
  marquées**, **frappe chargée** (maintenir), plongeon avec **onde de choc**, arrêt sur impact, collisions,
  points de vie, jalons, score et bilan calculés. Pas d'élan ni de dash.
- Trois longs parcours (4 à 6 minutes chacun) : Jardins, Marées, Orage — ressorts (dont **méga-rebond**
  en plongeant), **cages** de ronces à libérer, **fonceurs** qui chargent, **cœurs** (+1 PV), tunnels bas au
  **coup lourd**, grands vides à planer, **fuite** sur pont à usage unique, verglas, Carapaces, Tireurs,
  Lucioles, **boss** Gardien-racine.
- La dérive infinie, le récit et les trois **courses rythmées** (96 / 112 / 128 BPM, musique maîtresse,
  jugement « sur le temps ») restent disponibles par adresse directe (`?level=`).
- Desktop : ZQSD, Espace pour le saut/plané, **F ou clic gauche pour frapper**, Maj pour courir,
  S pour le plongeon, Échap pour la pause ; **touches remappables**. Mobile : **joystick virtuel**
  multitouch, boutons Saut et Frappe, portrait et paysage.
- Décors, personnages et ennemis dessinés localement, inspirés des principes de Rayman Legends
  (mouvement, lisibilité, rythme) sans en reprendre aucun asset, personnage, niveau ni musique.
  La [parité de gameplay](docs/journey-next/legends-parity.md) détaille ce qui est reproduit et ce qui ne l'est pas.
- Le carnet des sept maquettes reste sur `/journey-next/maquettes`. Sans Blazor : `/journey-next/game.html`
  (galerie) et `/journey-next/index.html` (maquettes), en servant le `wwwroot` Client, par exemple
  `python3 -m http.server 5182 --directory MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/wwwroot`.
- Tests dédiés : `npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:journey-next`.

La [galerie jouable](docs/journey-next/gallery.md) décrit le contenu, la validation et les limites.
La [parité de gameplay avec Rayman Legends](docs/journey-next/legends-parity.md) liste chaque mécanique,
ses tests et ses limites. L'[audit](docs/journey-next/audit.md), les [références vérifiées](docs/journey-next/references.md),
le [carnet de direction](docs/journey-next/design.md), les [étapes du vrai jeu](docs/journey-next/roadmap.md)
et l'[étude des vidéos et captures réelles](docs/journey-next/video-study.md) complètent le dossier.

- Interface construite avec MudBlazor
- Navigation entre plusieurs pages
- Scènes interactives Three.js
- Page d'accueil personnalisée
- Structure prête pour ajouter de nouvelles vues et composants

## Démarrage

Prérequis : **SDK .NET 10.0.401 ou correctif compatible** et Node.js 24 LTS ou supérieur
pour les outils JavaScript. L'hébergement nécessite les runtimes .NET et ASP.NET Core 10.0.12
ou un correctif de maintenance ultérieur de .NET 10.

Depuis la racine du dépôt, lance le projet serveur pour démarrer l'application complète :

```sh
dotnet run --project MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj
```

Pour lancer uniquement le client WebAssembly :

```sh
dotnet run --project MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/MudBlazorWebAppJeremyEtu.Client.csproj
```

## Structure

- `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/` : projet serveur et point d'entrée principal
- `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/` : projet client WebAssembly
- `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Tests/` : tests serveur, API et stockage isolé
- `README.md` : description et commandes utiles du dépôt

## Notes

- Le certificat HTTPS de développement peut être approuvé localement avec `dotnet dev-certs https --trust` si nécessaire.
- La solution cible .NET 10 et utilise le SDK sélectionné par `global.json`.

## Publication Azure

L'application est publiée sur l'App Service Windows `jeremyetu`, dans le groupe `jeremyetu_group`, avec .NET 10 et WebSockets activés.
L'offre F1 utilise un worker 32 bits. Le profil `AzureWindows` produit un package autonome
Windows x86 avec .NET / ASP.NET Core 10.0.12, même si le correctif disponible sur la plateforme
Azure est plus ancien. Aucune modification payante de l'offre n'est nécessaire.

Au 2 octobre 2026, Azure n'est pas relié à GitHub : un commit/push déclenche la CI de validation,
**pas un déploiement**. La publication décrite ici est un Zip Deploy explicite.

### Vérifications avant publication

```sh
dotnet restore MudBlazorWebAppJeremyEtu.sln --locked-mode
dotnet build MudBlazorWebAppJeremyEtu.sln -c Release --no-restore
dotnet test --solution MudBlazorWebAppJeremyEtu.sln -c Release --no-build
dotnet format MudBlazorWebAppJeremyEtu.sln --verify-no-changes --no-restore
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client ci --ignore-scripts
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run lint
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:stack
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:journey
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:draw
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client audit
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run check:updates
```

Après modification d'un module Journey, exécuter `npm run versions:journey` dans le Client
pour actualiser les empreintes de cache avant les tests et la publication.

### Configuration et données

- Ajouter **`GameToken__SigningKey`** dans les paramètres de l'App Service : clé aléatoire
  d'au moins 32 octets UTF-8, jamais versionnée. L'application refuse de démarrer en
  production sans clé valide ou avec une clé de développement. Une rotation de cette
  clé invalide les anciens JWT et impose une reconnexion.
- La clé locale est uniquement dans `appsettings.Development.json`, qui n'est pas publié.
- Les mots de passe utilisent PBKDF2 avec sel ; un ancien compte SHA-256 est migré à sa
  prochaine connexion réussie, sans changer son mot de passe.
- **Sauvegarder les données Azure `App_Data/auth`, `App_Data/profiles` et `App_Data/scores`
  avant toute publication.** Elles ne doivent jamais provenir du poste de développement.
- Ne pas utiliser `--clean true` sur ce site : il peut effacer les données runtime.
  `--clean false` n'est pas une sauvegarde : Zip Deploy peut aussi retirer des fichiers
  présents dans un ancien manifeste de déploiement. Pour un stockage durable à plus
  grande échelle, utiliser un service de données extérieur au dossier de publication.

### Package et déploiement

Authentification Azure CLI si nécessaire :

```sh
az login --use-device-code
```

Publication Release du serveur depuis la racine du dépôt, dans un **dossier de sortie neuf** :

```sh
dotnet publish MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj -c Release -p:PublishProfile=AzureWindows -o artifacts/azure-publish
```

Le profil produit un exécutable Windows et un `web.config` IIS pointant vers cet exécutable,
même depuis macOS. Le runtime embarqué évite de dépendre du calendrier de maintenance d'Azure.
Les niveaux Immersive et Journey sont inclus automatiquement. Vérifier que le package ne
contient ni `App_Data/auth`, ni `App_Data/profiles`, ni `App_Data/scores`, ni configuration
de développement. Ne pas réutiliser un ancien dossier qui contiendrait ces fichiers.
Le projet serveur fait échouer la publication si ces fichiers ou des sauvegardes
`*.orig` / `*.rej` sont encore présents dans le dossier de sortie.

Création de l'archive ZIP sous PowerShell :

```powershell
Compress-Archive -Path "artifacts/azure-publish/*" -DestinationPath "artifacts/azure-publish.zip" -Force
```

Sous macOS/Linux, depuis `artifacts/azure-publish`, utiliser `zip -r ../azure-publish.zip .`.
Le contenu publié doit être à la racine du ZIP, sans dossier parent.

Déploiement, après vérification de la clé de production et sauvegarde des données :

Sur Windows/IIS, une DLL chargée peut rester verrouillée même après `az webapp stop`.
Si cela bloque la copie, placer temporairement un `app_offline.htm` dans le dossier
Azure `site/wwwroot` pour arrêter proprement ASP.NET Core, puis attendre la libération
du verrou avant de publier. Retirer impérativement ce fichier après la tentative,
même en cas d'échec, pour remettre le site en ligne. Ne jamais supprimer un fichier
de maintenance préexistant sans en vérifier l'origine.

```sh
az webapp deploy --resource-group jeremyetu_group --name jeremyetu --src-path artifacts/azure-publish.zip --type zip --clean false
```

Vérification rapide :

```sh
az webapp show --resource-group jeremyetu_group --name jeremyetu --query "{state:state, defaultHostName:defaultHostName, httpsOnly:httpsOnly}"
```

Tester aussi `/`, `/journey`, `/immersive`, `/draw` et `/api/journey/levels` ; vérifier le
chargement des modèles, des sons et des modules JavaScript, ainsi que l'absence d'erreurs
dans la console du navigateur.

## Données runtime

- Les données runtime du mode Immersive sont stockées sous `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/App_Data`.
- Les niveaux de `App_Data/levels` et `App_Data/journey-levels` sont versionnés et publiés.
- Les dossiers `App_Data/auth`, `App_Data/profiles` et `App_Data/scores` sont exclus de Git **et de la publication**.
- Les captures `.playwright-cli/` et sauvegardes `*.orig` restent locales ; elles ne sont pas supprimées par le nettoyage.
