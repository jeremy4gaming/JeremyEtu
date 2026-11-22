# Jeux

Retour au [README](../README.md). Deux jeux sont jouables dans le navigateur : Horizons (`/journey`) et
Immersive (`/immersive`). Echo, jeu de plateforme 3D, est développé en Unity dans son propre dépôt et se
télécharge sur [itch.io](https://jeremy4gaming.itch.io/echo) ; le site n'en affiche que la carte.

## Horizons — jeu de glisse

La page `/journey` propose un jeu indépendant d'Immersive : cinq paysages à biomes distincts,
relief en 3D généré et recyclé au fil de la course, figures aériennes, éclats et présence des autres voyageurs en temps réel.
La V1 reste accessible sur `/immersive`.

- Sur ordinateur : maintenez `Espace` (ou cliquez sur le paysage) pour préparer le saut,
  relâchez pour décoller, puis maintenez en l'air pour effectuer une rotation.
- Sur téléphone : mêmes gestes avec le bouton **Sauter** ou en touchant le paysage.
- Le record de distance par biome est conservé dans le navigateur, sans compte.
- Les niveaux sont stockés en base SQLite et servis par `/api/journey/levels` : le serveur est
  requis (le mode Client seul sans API a été supprimé). Les fichiers de `App_Data/journey-levels/`
  ne sont que la source de l'import initial de la base.
- Le pipeline graphique est organisé sous `Scripts/journey/` : matériaux procéduraux TSL pour le sable,
  le ciel et la poussière, avec paramètres partagés pour la lumière et le cycle jour/nuit. La touche <code>`</code> ouvre le panneau local de réglage artistique.
- Les chunks du terrain sont générés autour du joueur puis libérés après son passage, afin de
  conserver une utilisation mémoire bornée pendant les longues sessions.
- Le rendu suit la fréquence de l'écran via `requestAnimationFrame` (60, 90, 120 Hz selon l'appareil),
  avec une physique indépendante à pas fixe de 120 Hz. La résolution interne s'adapte à la
  fréquence mesurée et à la puissance disponible, sans limiter artificiellement les images à 60 i/s.
- Le profil des dunes (`Terrain.ts`) et l'adaptation de résolution (`RenderQuality.ts`) sont
  indépendants de Three.js et vérifiés avec `npm run test:journey` depuis le projet Client.
  En développement, `/journey?debug` expose `window.__JOURNEY_DIAGNOSTICS__.snapshot()`
  (distance, FPS observés, chunks, draw calls, triangles, géométries et textures).

Ces contrôles reprennent les principes de séparation des systèmes, simulation déterministe et
QA navigateur de [threejs-game-skills](https://github.com/majidmanzarpour/threejs-game-skills),
adaptés à l'hébergement Blazor existant. Le compteur de FPS du navigateur est une mesure sur
l'appareil testé, pas une garantie de performances sur tous les smartphones.
- Chaque niveau V2 est une ligne de la table `JourneyLevels` (import initial depuis `src/MudBlazorWebAppJeremyEtu/App_Data/journey-levels/*.json`).
  Les points `terrain` (`x`, `y`) définissent le profil continu du sol ; les positions de
  `pickups` sont relatives au sol. Le relief et les éclats se répètent de manière continue
  au-delà de `length` : le début et la fin du terrain doivent se rejoindre sans cassure.
  Leurs couleurs et le biome sont définis dans le même fichier.
  Ajoutez un fichier avec un `id` unique composé de lettres minuscules, chiffres et tirets ;
  il sera disponible à la prochaine publication. Aucun éditeur de niveaux n'est exposé.

## Echo — jeu de plateforme 3D (Unity)

Echo est développé en Unity (dépôt séparé) et distribué sur [itch.io](https://jeremy4gaming.itch.io/echo)
pour Windows et macOS. Les deux versions web (Echo, galerie 2D, et Echo v2, 3D en WebGPU) ont été retirées du
site le 22 novembre 2026 ; leur code, leur conception et leurs ressources sources ont été repris dans le dépôt
Unity (`Reference/`, `docs/heritage-web/`, `SourceAssets/`). Ils restent aussi dans l'historique Git de ce dépôt.
