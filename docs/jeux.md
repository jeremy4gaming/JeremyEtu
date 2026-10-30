# Jeux

Retour au [README](../README.md). Trois jeux sont jouables dans le navigateur : Horizons (`/journey`),
Immersive (`/immersive`) et Echo (`/echo`).

## Horizons — jeu de glisse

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

## Échos — Journey Next, jeu de plateforme indépendant

La page **`/echo`** ouvre une **galerie jouable** : on y marche jusqu'à trois tableaux,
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
  La [parité de gameplay](echo/legends-parity.md) détaille ce qui est reproduit et ce qui ne l'est pas.
- Le carnet des sept maquettes reste sur `/echo/maquettes`. Sans Blazor : `/echo/game.html`
  (galerie) et `/echo/index.html` (maquettes), en servant le `wwwroot` Client, par exemple
  `python3 -m http.server 5182 --directory MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/wwwroot`.
- Tests dédiés : `npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:echo`.

La [galerie jouable](echo/gallery.md) décrit le contenu, la validation et les limites.
La [parité de gameplay avec Rayman Legends](echo/legends-parity.md) liste chaque mécanique,
ses tests et ses limites. L'[audit](echo/audit.md), les [références vérifiées](echo/references.md),
le [carnet de direction](echo/design.md), les [étapes du vrai jeu](echo/roadmap.md)
et l'[étude des vidéos et captures réelles](echo/video-study.md) complètent le dossier.
