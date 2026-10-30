# Game design references — method

Before each major feature, research 2–5 pertinent games via credible source or observed gameplay. Record what is directly documented versus a design inference. Apply principles, never copy proprietary assets, code, music, names, UI or identity. Required entry:

## Game Design References

### Reference 1
Game:
Feature studied:
What works:
Relevant principle:

### Reference 2
Game:
Feature studied:
What works:
Relevant principle:

## Application to our game
Problem:
Principles identified:
What we should implement:
Why:
Expected player experience:
Technical impact:
Performance impact:

Link sources and explain when detailed input behavior cannot be inferred from promotional material. GameDesignResearchAgent supplies findings; GameDirector approves implementation.

## GAME-002 — timing et lisibilité du saut (2026-09-24)

## Game Design References

### Reference 1
Game: Celeste ([site officiel](https://www.celestegame.com/)).
Feature studied: précision des commandes dans un platformer « super-tight, hand-crafted » (description officielle).
What works: la promesse de précision rend l'intention du joueur lisible; le site ne documente pas les détails techniques de l'input. Il s'agit ici d'un principe de conception, pas d'un mécanisme mesuré dans Celeste.
Relevant principle: un geste annoncé doit produire son effet au moment annoncé; une interruption externe ne doit pas être interprétée comme une action volontaire.

### Reference 2
Game: Alto's Odyssey ([site officiel et bandes-annonces](https://www.altosodyssey.com/)).
Feature studied: glisse, saut et exploration en mouvement dans un paysage continu (présentation officielle).
What works: la simplicité apparente des gestes laisse de l'espace à la maîtrise et au paysage; le site n'établit pas les valeurs exactes de charge ni le timing du saut.
Relevant principle: préserver un contrôle simple et expressif, avec une anticipation claire avant l'action.

## Application to our game
Problem: Horizons annonce « maintenir pour préparer, relâcher pour décoller » alors que le code décolle parfois pendant le maintien; blur et annulation peuvent aussi décoller.
Principles identified: causalité du geste, continuité de la glisse, tolérance aux interruptions sans action surprise.
What we should implement: accumulation de charge au sol pendant la pression; décollage uniquement au relâchement intentionnel, éventuellement via coyote après sortie du sol; annulation explicite sur blur, masquage, pointercancel et fin de session. Rotation en l'air conservée pour une nouvelle pression.
Why: correspondance entre tutoriel, action et résultat sans seconde implémentation de la physique.
Expected player experience: saut choisi au bon instant, figures déclenchées intentionnellement et reprise sans saut fantôme.
Technical impact: gardes de `release()` et `cancelInput()` séparé, conservation de `jump()` et de la simulation à 120 Hz; vérification comportementale en navigateur.
Performance impact: constant; suppression d'une branche de buffer obsolète, pas de nouvelle allocation par frame.

## GAME-003 — sélection sûre et démarrage (2026-09-24)

## Game Design References

### Reference 1
Game: Celeste ([site officiel](https://www.celestegame.com/)).
Feature studied: lisibilité de la progression au fil de séquences construites à la main.
What works: une expérience précise suppose que l'action sélectionnée correspond à l'état affiché; c'est une inférence UX et non une description de ses écrans de chargement.
Relevant principle: l'interface doit annoncer honnêtement ce qui est prêt avant d'accepter une entrée irréversible.

### Reference 2
Game: Alto's Odyssey ([site officiel](https://www.altosodyssey.com/)).
Feature studied: passage du choix d'une destination au déplacement contemplatif.
What works: une entrée simple et claire évite les interruptions de la boucle de glisse; aucune mécanique de chargement spécifique n'est revendiquée par la source.
Relevant principle: éviter toute incertitude sur le monde dans lequel démarre la course.

## Application to our game
Problem: sélection UI immédiate, chargement JS asynchrone et Start encore actif; échec de sélection ultérieure non affiché.
Principles identified: retour clair, cohérence entre niveau visible et niveau chargé, état de chargement explicite.
What we should implement: désactiver Start et les autres choix pendant un chargement, ne confirmer la sélection affichée qu'après succès, afficher erreur et réessai; côté JS bloquer Start tant que `selectLevel` est en vol et vérifier les retours asynchrones obsolètes.
Why: protection à la fois visuelle et côté simulation contre les courses asynchrones.
Expected player experience: le bouton ne démarre jamais le mauvais biome; panne réseau compréhensible et récupérable.
Technical impact: gardes Razor et JS autour des appels existants, sans nouveau gestionnaire de niveaux.
Performance impact: négligeable; aucun travail par frame.

## Technical reference study — open-source Three.js games (2026-09-24)

These repositories are **technical references**, distinct from the game-design observations above. Publicly readable source does not by itself justify importing code or assets. Examine the exact implementation and license before any reuse; here we extract principles only.

### Reference 1
Game: [Redrock — StarKnightt/redrock](https://github.com/StarKnightt/redrock), inspected [`src/world/track.js`](https://github.com/StarKnightt/redrock/blob/main/src/world/track.js) and [`src/car/camera.js`](https://github.com/StarKnightt/redrock/blob/main/src/car/camera.js).
Feature studied: downhill route composition and velocity-led camera.
What works: the track file describes an explicit schedule of straights/corners across phases rather than an unstructured random walk; downstream systems sample one route representation. The camera file describes velocity-following and time-aware damping, so visual drift is legible rather than forcing the world to spin around the car.
Relevant principle: curate the *sequence* of procedural moments, keep a single source of terrain truth, frame the upcoming path. A car's three-axis camera, drift simulation and circuit geometry are not directly transferable to Horizons' side-view orthographic runner.

### Reference 2
Game: [Minecraft Three.js — vyse12138/minecraft-threejs](https://github.com/vyse12138/minecraft-threejs), inspected [`src/terrain/index.ts`](https://github.com/vyse12138/minecraft-threejs/blob/main/src/terrain/index.ts).
Feature studied: bounded world rendering and asset reuse.
What works: terrain initialization uses instanced block meshes and a generation worker for a fixed visible window around the camera.
Relevant principle: keep visible resources bounded independently of travelled distance. Horizons **already** streams five chunks, uses instanced pebbles and evaluates deterministic heights; a voxel worker or wholesale chunk rewrite would add cost without evidence of need.

### Reference 3
Game: [Wasteland Rally — askarthemasss/wasteland-rally](https://github.com/askarthemasss/wasteland-rally), inspected [`src/core/GameState.ts`](https://github.com/askarthemasss/wasteland-rally/blob/main/src/core/GameState.ts).
Feature studied: explicit session states and update coordination.
What works: `MENU`, `COUNTDOWN`, `RACING`, `PAUSED`, `FINISHED` form a readable lifecycle and coordinate subsystem updates.
Relevant principle: make legal transitions and ownership explicit so UI/loading/running cannot disagree; Horizons can enforce this in existing Razor/JS states before considering an additional state machine.

### Reference 4
Game: [Nordschleife Racer — yassinsolim/nordschleife-racer](https://github.com/yassinsolim/nordschleife-racer), inspected [`src/Application/Racing/Camera/RaceChaseCamera.ts`](https://github.com/yassinsolim/nordschleife-racer/blob/main/src/Application/Racing/Camera/RaceChaseCamera.ts).
Feature studied: camera speed response and resilient input lifecycle.
What works: speed-sensitive framing, reusable scratch vectors and explicit blur/pointer lock handling are visible in the camera code.
Relevant principle: vary framing with motion while bounding allocations and cancelling stale input. Its perspective FOV and car-specific constraints should not be transplanted into an orthographic sandboard scene.

## Application to our game
Problem: Horizons has deterministic but perceptibly repeating acts; the next steps also need camera anticipation and reliable performance measurements.
Principles identified: composed deterministic sequences (Redrock), bounded visible resources (Minecraft Three.js), explicit run/load transitions (Wasteland Rally), speed-aware readable framing (Nordschleife Racer).
What we should implement: for GAME-011, vary act order and reward/risk beats using the existing `worldAct`/`Terrain` functions with seam/reachability tests. For GAME-010, prototype subtle speed-dependent lead/height in the current orthographic camera after measuring readability. For GAME-017, verify draw-call instrumentation before pursuing instancing or pooling work. GAME-003 already adds readiness guards using the existing state rather than a second simulation coordinator.
Why: these changes extend working Horizons systems without replacing them with vehicle or voxel architecture.
Expected player experience: more memorable runs, visible route choices and stable motion without new controls.
Technical impact: incremental changes to `WorldSequence.js`, `Terrain.js`, camera logic and targeted tests, subject to separate ownership.
Performance impact: keep five-chunk cap and render-state-in-JS invariant; benchmark CPU/GPU/draw calls and asset loading before altering instancing/LOD.

## GAME-012 — retours de réception et figures (recherche 2026-09-24)

## Game Design References

### Reference 1
Game: [Alto's Odyssey (fiche officielle)](https://apps.apple.com/us/app/altos-odyssey/id1182456409).
Feature studied: commandes simples, figures et combos au sein d'une descente contemplative.
What works: la description mentionne le système de figures à une touche et les combos, ainsi qu'un mode Zen; elle ne spécifie pas le timing exact des retours de réception. Principe inféré: rendre le résultat lisible au contact, puis rendre la priorité au paysage.
Relevant principle: une récompense brève, à l'instant causal, sans saturer toute la durée du saut.

### Reference 2
Game: [Celeste (site officiel)](https://www.celestegame.com/).
Feature studied: précision des réponses d'un platformer exigeant.
What works: le site décrit un jeu « super-tight, hand-crafted », sans documenter précisément ses animations de réception. Inférence: les retours doivent correspondre à l'issue réelle de la simulation.
Relevant principle: distinguer succès et réception difficile uniquement après résolution physique.

### Reference 3
Game: [Nordschleife Racer — DriftSmoke.ts](https://github.com/yassinsolim/nordschleife-racer/blob/main/src/Application/Racing/Effects/DriftSmoke.ts), [licence MIT](https://github.com/yassinsolim/nordschleife-racer/blob/main/LICENSE) (référence technique, pas observation de gameplay).
Feature studied: bornes explicites des effets de mouvement.
What works: le code distingue des limites de particules selon la qualité/performance.
Relevant principle: borner les ressources des effets et éviter tout coût qui croît avec la durée de course. Aucun code ni asset repris.

## Application to our game
Problem: `Journey.razor.js` utilise le même anneau à chaque réception alors que les points, vitesse et sons diffèrent; une notice de figure peut être immédiatement remplacée par celle d'un éclat.
Principles identified: résultat d'abord, signal visuel/sonore bref à l'impact, visibilité du relief, budget borné.
What we should implement: classifier la réception (ordinaire, figure propre, difficile) à partir du résultat existant, varier légèrement l'anneau et la compression du rider, protéger momentanément la notice d'une figure des annonces d'éclats. Ne pas changer physique ou score.
Why: comprendre sans ambiguïté pourquoi une figure compte et reprendre rapidement la lecture du sol.
Expected player experience: récompense immédiate mais discrète, sans encombrement visuel.
Technical impact: réutiliser les objets existants et une durée de feedback JS bornée; tester les arrivées rapprochées et la coïncidence avec un pickup.
Performance impact: aucun nouveau mesh à chaque réception ni appel Blazor par frame; surveiller les draw calls et l'audio sur appareil mobile.

## GAME-018 — pause explicite (2026-09-24)

## Game Design References

### Reference 1
Game: [Wasteland Rally — GameState.ts](https://github.com/askarthemasss/wasteland-rally/blob/main/src/core/GameState.ts) (étude technique).
Feature studied: états MENU/RACING/PAUSED/FINISHED distincts.
What works: la source traite la pause comme une transition explicite du cycle de course, indépendamment du rendu.
Relevant principle: un arrêt volontaire doit suspendre la simulation et les commandes sans mettre fin à la session.

### Reference 2
Game: [Alto's Odyssey (fiche officielle)](https://apps.apple.com/us/app/altos-odyssey/id1182456409).
Feature studied: jeu contemplatif qui laisse le joueur choisir son rythme (description du Zen Mode).
What works: la description revendique un mode contemplatif; elle ne spécifie pas les contrôles d'une pause.
Relevant principle (inférence): offrir une interruption lisible sans pénaliser ni perdre la progression de la session.

## Application to our game
Problem: Horizons peut être mis en arrière-plan mais n'a pas de pause utilisateur; sur mobile un appel ou une interruption rend la session difficile à maîtriser.
Principles identified: transition explicite, conservation de l'état, annulation des entrées tenues, reprise sans accumulation de physique.
What we should implement: bouton Pause/Reprendre et touches Échap/P pendant la course; interrompre les pas fixes et le score musical, garder le décor visible et reprendre au même endroit; masquer les commandes de saut lorsque la pause est affichée.
Why: créer une session confortable sans redémarrage involontaire.
Expected player experience: arrêt et reprise immédiats, avec score, route et distance conservés.
Technical impact: réutiliser `state.paused` et `accumulator`, callbacks UI Blazor existants; ne pas ajouter un second game loop.
Performance impact: aucune allocation par frame; monde statique encore rendu derrière l'overlay.

## GAME-015 — trois objectifs de maîtrise par course (2026-09-24)

## Game Design References

### Reference 1
Game: [Alto's Adventure (site officiel)](https://altosadventure.com/).
Feature studied: boucle de glisse infinie et envie de recommencer.
What works: l'existence de la descente infinie est documentée; l'efficacité de courts défis de maîtrise est une inférence, pas une description de leurs règles exactes.
Relevant principle: inviter à rejouer en valorisant des actions différentes plutôt qu'un seul record de distance.

### Reference 2
Game: [OlliOlli World (fiche officielle)](https://store.steampowered.com/app/1190170/OlliOlli_World/).
Feature studied: figures, défis et choix de parcours dans une glisse expressive.
What works: la fiche présente des figures et différents chemins. Les barèmes et missions exactes ne sont pas transposés.
Relevant principle: une bifurcation et une figure réussie deviennent des buts compréhensibles sans complexifier les commandes.

## Application to our game
Problem: distance, éclats et score progressent, mais le joueur n'a pas de raison lisible d'essayer une figure ou la voie haute pendant une nouvelle course.
Principles identified: objectifs courts à compétences distinctes, validation au moment de l'action, récompense unique par course, choix libre.
What we should implement: trois défis affichés au HUD et au résultat : réception d'une figure propre, emprunt de la voie haute, deux éclats hauts pendant un même acte. Chaque défi rapporte un bonus de points une seule fois par session.
Why: utiliser les mécanismes déjà présents pour enseigner la maîtrise et donner une raison de rejouer, sans grind ni nouvelle monnaie.
Expected player experience: savoir quoi tenter ensuite et reconnaître son progrès sans perdre le ton contemplatif.
Technical impact: quelques indicateurs JS réinitialisés à chaque course, transmis dans le callback HUD existant; aucune donnée serveur.
Performance impact: évaluation uniquement sur événements de réception/route/collecte, un booléen supplémentaire dans le HUD périodique.

## GAME-011 — ponctuation discrète des lignes d'éclats (2026-09-24)

## Game Design References

### Reference 1
Game: [Redrock — track.js](https://github.com/StarKnightt/redrock/blob/main/src/world/track.js) (étude technique).
Feature studied: composition explicite de séquences de descente plutôt qu'un tirage local sans mémoire.
What works: le code organise le parcours en phases; les règles de placement exactes ne s'appliquent pas à Horizons.
Relevant principle: varier des motifs prévisibles par acte, conserver les lignes de récompenses lisibles.

### Reference 2
Game: [Alto's Odyssey (site officiel)](https://www.altosodyssey.com/).
Feature studied: glisse et lecture du paysage continu.
What works: le paysage et la glisse sont présentés ensemble; aucun espacement numérique des collectibles n'est documenté.
Relevant principle (inférence): les récompenses doivent annoncer la trajectoire sans surprendre le joueur.

## Application to our game
Problem: chaque acte reproduit les mêmes coordonnées pour tous les éclats hauts, rendant le choix de voie prévisible mais monotone.
Principles identified: introduction stable, variations bornées, identité déterministe indépendante de l'ordre de chargement.
What we should implement: laisser le premier acte et les positions de guide fixes; déplacer légèrement trois éclats hauts intermédiaires dans les actes suivants, avec leurs éclats bas associés, sans déplacer les extrémités du pont.
Why: préserver la maîtrise tout en réduisant le copier-coller perceptible.
Expected player experience: une ligne reconnaissable avec des rythmes un peu différents à chaque horizon.
Technical impact: une fonction pure index d'acte/biome/slot; IDs de collectibles inchangés; tests de bornes et de reproductibilité.
Performance impact: quelques opérations de hash à la création du chunk uniquement, zéro coût par image.

## GAME-014 — mix et ambiance du monde (2026-09-24)

## Game Design References

### Reference 1
Game: [Journey (site officiel)](https://thatgamecompany.com/journey/).
Feature studied: intégration du paysage et de l'ambiance dans une exploration contemplative.
What works: la présentation officielle met en avant voyage, paysage et musique; la topologie de mixage n'est pas documentée.
Relevant principle (inférence): l'ambiance sert de fond continu tandis que les réponses aux actions doivent rester distinctes.

### Reference 2
Game: [Celeste (site officiel)](https://www.celestegame.com/).
Feature studied: lisibilité des interactions d'un platformer précis.
What works: la précision du contrôle est revendiquée; le mix des sons ne l'est pas. Inférence: l'événement sonore court doit rester audible indépendamment de la musique.
Relevant principle: séparer effets ponctuels et bande musicale dans les réglages pour respecter les préférences du joueur.

## Application to our game
Problem: le seul bouton de volume coupe tout; la musique et les effets ne sont pas réglables séparément, le vent n'a pas de couche d'ambiance dédiée.
Principles identified: profondeur sonore discrète, réglages simples, maîtrise des niveaux et de la charge CPU/audio.
What we should implement: réutiliser l'AudioContext et le gain master existants, ajouter gains musique/effets/ambiance, un vent synthétique filtré léger et un panneau accessible avec quatre volumes persistés localement.
Why: le joueur choisit le poids de chaque couche sans interrompre le rythme de jeu.
Expected player experience: paysage plus vivant, tricks toujours audibles même avec musique basse, aucun saut de volume brutal.
Technical impact: bus enfants créés une seule fois au démarrage; réglages appliqués sans réinitialiser musique/physique; source d'ambiance bornée et nettoyée au dispose.
Performance impact: un bruit continu filtré et quelques gains; aucune nouvelle requête ni allocation par image.

## GAME-011 — lecture du choix de route (2026-09-24)

## Game Design References

### Reference 1
Game: [Alto's Odyssey (site officiel)](https://www.altosodyssey.com/).
Feature studied: lisibilité d'une trajectoire simple dans une descente continue.
What works: la descente est présentée comme un geste simple; les règles exactes d'annonce d'embranchement ne sont pas documentées.
Relevant principle (inférence): communiquer un choix avant que sa rampe ne soit dans le champ caméra.

### Reference 2
Game: [Redrock — track.js](https://github.com/StarKnightt/redrock/blob/main/src/world/track.js) (référence technique).
Feature studied: parcours composé en phases et signaux d'approche.
What works: la structure explicite permet d'identifier une transition dans le parcours sans lire la géométrie à chaque frame.
Relevant principle: utiliser les coordonnées d'acte déjà connues pour afficher un avertissement bref et sa récompense.

## Application to our game
Problem: le HUD annonce le haut/bas mais ne relie pas ce choix aux deux éclats hauts requis par le défi de maîtrise, invisible lorsque le prochain défi affiché est une figure.
Principles identified: annonce avant la rampe, instructions courtes, compteur seulement sur la bonne voie et dans le même acte.
What we should implement: dans le champ `routeHint` existant, annoncer la voie haute et les deux éclats avant x=62 puis afficher 0/2 ou 1/2 en haut, sans toucher aux collisions.
Why: apprendre une action et son but dans le même coup d'œil.
Expected player experience: bifurcation anticipée, récompense compréhensible et progression perceptible.
Technical impact: composition d'une chaîne au rythme actuel du HUD; aucune nouvelle interop.
Performance impact: négligeable; aucun travail géométrique supplémentaire.

## GAME-019 — Horizon Fold, séquence d'ouverture (2026-09-24)

## Game Design References

### Reference 1
Game: [Journey — thatgamecompany](https://thatgamecompany.com/journey/).
Feature studied: cheminement vers un repère paysager avec glisse, ruines, musique et horizon (description officielle).
What works: un but visible donne de l'échelle; l'ordre des plans et le timing précis de l'ouverture sont ici une inférence, pas une observation certifiée.
Relevant principle: un repère lointain guide le regard tandis que le terrain proche reste lisible.

### Reference 2
Game: [Alto's Odyssey (fiche officielle)](https://play.google.com/store/apps/details?id=com.noodlecake.altosodyssey&hl=en_US).
Feature studied: descente simple à une touche, paysages variés, météo et lumière changeantes.
What works: ces caractéristiques sont décrites officiellement, mais ni le cadrage ni les positions des objets ne sont documentés.
Relevant principle (inférence): commencer par un geste fiable puis révéler le paysage par étapes spatiales.

### Reference 3
Game: [GRIS — Nomada Studio](https://nomada.studio/gris-game/).
Feature studied: monde évocateur avec animation, musique et défis facultatifs.
What works: la description revendique le monde et sa progression; notre principe de contraste narratif reste une inférence de direction artistique.
Relevant principle: réserver une respiration avant un moment visuel marquant au lieu d'intensifier chaque seconde.

## Application to our game
Problem: les trois biomes ont déjà des palettes et des landmarks mais l'ouverture ne possède pas un motif commun reconnaissable, tandis que la première fourche et les éclats doivent rester lisibles en portrait.
Principles identified: destination visible, montée graduelle, contraste réservé aux lignes jouables, spectacle hors du couloir de collision.
What we should implement: Horizon Fold, deux plis de pierre asymétriques en une silhouette sombre ouverte sur le ciel, à x=48 par acte derrière rider/éclats; une légère respiration caméra autour du landmark x=20 et une expansion elliptique du pulse déjà présent lors d'une figure propre. Aucun contrôle, obstacle ou asset externe nouveau.
Why: la silhouette relie les trois mondes à une identité propre, la voie haute tintée distingue les choix, la réponse de réception valorise la maîtrise.
Expected player experience: du calme au départ, un repère intrigant, un chemin haut/bas clair, puis une récompense visuelle brève pour le geste réussi.
Technical impact: un mesh indexé et matériau partagé par niveau (≤1 instance chargée par acte visible), déterminisme par coordonnées monde, cleanup à la destruction du niveau; caméra et VFX avec durées bornées.
Performance impact: au plus un draw candidat additionnel lorsque visible, zéro texture, zéro allocation par frame; comparer FPS/appels/triangles et captures en portrait/desktop avant de déclarer la composition validée.

**Review d'intégration :** le prototype Horizon Fold a été retiré après captures réelles : silhouette rectangulaire et coupée, elle cachait la lecture du HUD/relief. Les principes conservés sont l'amorce caméra limitée, les reliefs existants mieux séparés, les nuages TSL plus directionnels, la silhouette du rider et la réponse de réception. Les coûts du prototype ne s'appliquent pas à la version intégrée.

## GAME-026 — quatrième biome (2026-09-25)

## Game Design References

### Reference 1
Game: Journey — [site officiel thatgamecompany](https://thatgamecompany.com/journey/) ; [GDC Vault « Sand Rendering in Journey », John Edwards](https://www.gdcvault.com/play/1017742/).
Feature studied: ruines comme repères d'un désert contemplatif ; matériau du sol comme porteur d'identité.
What works: documenté — « Soar above ruins and glide across sands as you explore the secrets of a forgotten civilization » ; l'abstract GDC indique trois ans de raffinement du rendu du sable. Inférence : l'identité d'un lieu tient d'abord à peu de moyens très maîtrisés (sol, lumière, silhouettes), pas à la quantité d'objets.
Relevant principle: faire porter l'identité du biome par palette, lumière et silhouettes lisibles ; ne pas dupliquer une technologie de sol signature (sable scintillant).

### Reference 2
Game: Alto's Odyssey — [fiche Google Play officielle](https://play.google.com/store/apps/details?id=com.noodlecake.altosodyssey&hl=en_US).
Feature studied: biomes à identité visuelle et jouable ; éclairage dynamique.
What works: documenté — « From the dunes, to the canyons, to the temples… each area boasting unique visuals and gameplay » ; « dynamic lighting and weather effects like sandstorms and shooting stars ». Les règles internes des biomes ne sont pas documentées.
Relevant principle: un nouveau biome doit associer une identité visuelle **et** une opportunité de jeu propre ; Horizons partage déjà dunes/canyon/temple, donc le quatrième doit s'en éloigner (nuit, terrasses, aqueduc). Éviter ballons à rebond, lianes à grinder, wall-ride, lémuriens, tempêtes et étoiles filantes comme événements.

### Reference 3
Game: Sable — [page Steam officielle](https://store.steampowered.com/app/757310/Sable/).
Feature studied: ruines et vestiges comme récompense de l'exploration dans un désert.
What works: documenté — « vast deserts and mesmerizing landscapes, capped by the remains of spaceships and ancient wonders ». Inférence : la ruine fonctionne comme promesse visible à l'horizon plutôt que comme obstacle.
Relevant principle: la ruine structure le parcours (aqueduc = voie haute) et l'horizon (porte lunaire) ; aucune épave de vaisseau, masque, moto flottante ni style au trait.

### Reference 4
Game: GRIS — [site officiel Nomada Studio](https://nomada.studio/gris-game/).
Feature studied: progression du monde perçue à travers l'évolution visuelle.
What works: documenté — « Her journey through sorrow is manifested in her dress… revealing new paths to explore » et une expérience « free of danger, frustration or death ». Le lien couleur/progression est ici une inférence de direction artistique, non une citation.
Relevant principle: la palette marque une étape de voyage (aube → jour → crépuscule → nuit) ; un monde contemplatif peut rester sans échec punitif.

### Reference 5
Game: [Redrock — StarKnightt/redrock](https://github.com/StarKnightt/redrock), inspecté [`src/world/environment.js`](https://github.com/StarKnightt/redrock/blob/main/src/world/environment.js) (étude technique ; **aucune licence déclarée** via l'API GitHub → tous droits réservés, principes seulement).
Feature studied: palettes par chapitre et bande de valeurs lisibles.
What works: le commentaire du chapitre « gorge » documente qu'un albédo plus sombre sous ombre a fait disparaître la séparation des contours ; la valeur a été remontée dans la bande commune en gardant la teinte la plus froide.
Relevant principle: identifier le biome par la **teinte**, garder les **valeurs** du sol et du rider dans une bande lisible. Le pipeline cel/outline et la caméra perspective ne sont pas transposables à l'orthographique latéral.

## Application to our game
Problem: trois biomes chauds/bleus partagent un rythme de relief symétrique ; le choix de voie reste abstrait (bande de sable suspendue) ; un biome nocturne risque d'effacer rider, route et éclats.
Principles identified: identité par teinte + valeur lisible (Redrock), biome = visuel + opportunité de jeu (Alto), ruine structurante (Sable/Journey), palette-étape de voyage (GRIS, inférence), chaud = interactif / froid = décor.
What we should implement: « Les arches de lune » (`arches-de-lune`, difficulté 4) : relief en terrasses (marches nettes, paliers plats, remontées), voie haute habillée en aqueduc à piliers, repères de bord de marche, porte lunaire en héros, ciel étoilé shader, lumière lunaire froide et éclats/lanternes ambrés ; thème musical en la mineur 128 BPM.
Why: nouveauté de lecture (sauter avant la marche pour planer vers le palier, passer sous ou sur l'aqueduc) sans nouveau contrôle, système physique ni texture.
Expected player experience: calme nocturne, décor froid et profond, cibles chaudes évidentes ; des bords de terrasse qui invitent au saut long et à la figure, une bifurcation lisible au-dessus et en-dessous des arches.
Technical impact: `biomeKind()` pur dans `WorldSequence.js` (clé `ruins`, sel 157, relief .7), JSON client+serveur identiques, palette/props dans `Scenery.js`/`Landmarks.js`, ciel/lumière dans `Environment.js`, deux nœuds GLB (`RuinsPier`, `RuinsMoonGate`), un thème dans `Music.js`. Aucun champ JSON nouveau (le record `JourneyLevel` ignorerait des champs inconnus).
Performance impact: étoiles = quelques opérations par fragment du ciel existant (0 draw, 0 texture) ; piliers = 1 `InstancedMesh` par chunk concerné (≤2 visibles) ; repères = ≤5 mailles d'une matière ; héros substitué (net ≈0) ; 0 allocation par image ; scenery.glb + quelques dizaines de Ko (estimation). Mesurer FPS/draws/triangles au même x que les falaises.

**Sources techniques connexes :** Minecraft Three.js [`src/core/index.ts`](https://github.com/vyse12138/minecraft-threejs/blob/main/src/core/index.ts) (MIT) confirme couleur de brouillard = fond — Horizons le fait déjà (`FogExp2(skyBottom)`) ; ses textures de blocs importées ne sont pas réutilisables. Minicraft, Axis Rush, Racing Circuit et Subway Surfers Three.js : URL non consignées dans `.opencode/notes/`, non inspectés pour ce biome (voxel, circuit, couloirs sans rapport direct avec un relief latéral) — à fournir par GameDirector si nécessaire.

Spec complète (palette, terrain, props, lumière, musique, critères d'acceptation) : voir `.opencode/notes/agents/game026-spec.md`; décision de GameDirector : biome retenu « Les arches de lune » (`arches-de-lune`).
