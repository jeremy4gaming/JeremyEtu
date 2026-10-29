# Journey Next — architecture et étapes du vrai jeu

## État livré

- **Étape 0 (maquettes)** : sept planches, conservées sur `/journey-next/maquettes`.
- **Étapes 1, 2, 4, 5, 6 en version prototype** : hub jouable, moteur de plateforme, quatre parcours conçus et le mode infini, décrits dans [gallery.md](gallery.md). Les modules `game/` (Simulation, Levels, WorldView, Art, Game, ShellView) remplacent l'architecture cible ci-dessous pour ces points.
- **Ajouté ensuite** : parois à escalader, frappe chargée, onde de choc, arrêt sur impact, ennemis variés et boss, ressorts / courants d'air / planches friables, trois courses rythmées sur horloge audio, particules et avant-scène. Voir [legends-parity.md](legends-parity.md).
- **Encore à faire** : sauvegarde de progression et déverrouillage, partitions musicales composées et mixées, eau et cordes, tests sur appareils réels (étapes 7–8).

Historique : la première livraison ne contenait qu'un atelier. `PreviewScene.js`, `MusicPreview.js` et `Prototype.js` restent le renderer et le contrôleur **des maquettes**.

## Architecture cible

```text
Pages/JourneyNext.razor                   hébergement / erreurs / cycle de vie
Layout/JourneyNextLayout.razor            layout indépendant
wwwroot/Css/JourneyNext.css               styles exclusivement Next
wwwroot/js/journey-next/
  Catalog.js                             direction, expériences, maquettes
  Settings.js                            réglages propres à Next
  PreviewInput.js                        intentions ZQSD / joystick / manette et remappage
  BeatClock.js                           transport testable sans Three.js
  Prototype.js                           navigation de l'atelier
  PreviewScene.js                         scènes artistiques originales
  PreviewArt.js                           sculpture organique, textures et décors peints locaux
  Choreography.js                         enchaînement scénarisé, pas une physique
  MusicPreview.js                         esquisses originales et mixeurs
  Standalone.js                           chargement de l'atelier HTML seul
  [futurs modules, non implémentés]
  game/Game.js                           orchestration par instance
  game/Simulation.js                     pas fixe 120 Hz, sans DOM/Three
  game/Collision.js                      volumes XY et balayages continus
  game/PlayerController.js               course, saut, frappe, plané, rebond et plongeon
  game/Enemies.js                        patrouilles, états de combat et réactions
  game/Input.js                          clavier/manette/tactile → intentions
  game/Camera.js                         anticipation, amortissement, limites
  game/LevelDirector.js                   événements/checkpoints en beats
  game/Audio.js                          transport Web Audio maître
  game/World.js                          rendu séparé des colliders
  game/Infinite.js                       segments seedés, fenêtre bornée
  game/Progress.js                       sauvegarde Next versionnée
  game/Hud.js                            état à faible fréquence, sans interop par frame
wwwroot/journey-next/levels/              futurs niveaux / partitions JSON
```

Le runtime de jeu sera importé à la demande, sans démarrer l'atelier ou Horizons en parallèle. La route `/journey-next/maquettes` conservera les planches consultables. L'import map partagée reste l'unique définition de Three.js. Aucun appel à l'API, au hub, aux sauvegardes ou aux objets de scène Journey.

## Contrats à stabiliser avec le premier niveau

- `InputFrame` : axes, course maintenue, saut pressé/maintenu/relâché, frappe, attaque plongeante, pause. Tous les périphériques produisent le même contrat ; les événements `blur`/`pointercancel` remettent à zéro sans action. ZQSD, joystick multitouch, clic gauche et remappage conservés depuis les maquettes.
- Simulation déterministe : positions/vitesses, volumes AABB/capsules 2D, contacts et événements. Aucune allocation Three.js dans le pas de physique.
- Saut **sur pression**, hauteur variable au relâchement ; contrairement à la charge de glisse Horizons. Hypothèses initiales : coyote **100 ms**, buffer **120 ms**, à ajuster en jeu, pas « constantes Rayman ».
- Pas d'élan/dash autonome. Course, saut, frappe au sol/en l'air, plané, rebond sur contact mural et attaque plongeante composent le vocabulaire retenu. La frappe ne doit pas interrompre le mouvement aérien.
- Combat : anticipation, courte fenêtre d'impact, récupération, hitbox orientée, dégâts une seule fois par frappe, réaction visible. Ennemis hors des réceptions obligatoires et introduits avant leurs variantes. Tests de portée/annulations/anti-farming et de télégraphes avant composition des trois parcours musicaux.
- Le rendu interpole les deux états physiques. Le renderer, la physique et la caméra ne partagent pas de variables globales.
- Partition : objets `{ beat, action, duration, lane, telegraphBeats }` ; distances dérivées d'une vitesse de parcours et du BPM, pas du débit de frames.
- Musique : `AudioContext.currentTime` comme temps maître, programmation anticipée, sauvegarde du transport à la pause ; reprise sans double attaque ni rattrapage brutal après onglet masqué.
- Hors musique : rythme visible mais aucun saut refusé parce qu'il est hors tempo. Les secrets ne doivent pas imposer de retour arrière dans une séquence musicale à progression continue.
- Save Next : clé et schéma séparés, récupération en mémoire si stockage bloqué, jamais de migration destructive de Horizons.

## Séquence de développement et critères de sortie

| Étape | Résultat attendu | Porte de qualité |
| --- | --- | --- |
| **0 · Audit + maquettes** | Nouvelle route, sept supports interactifs, recherche vérifiée, originalité et architecture documentées. | Routes existantes intactes ; build/lint/tests ; formats desktop et mobile consultables ; pas de prétention de jeu fini. |
| **1 · Mouvement / rendu** | Moteur séparé, contrôleur, collisions, caméra, Sile animé, frappe et premiers ennemis. | Saut variable/buffer/coyote, course/plané/rebond/plongeon ; impacts uniques et portée honnête ; pas de traversée à haute vitesse ; annulation et disposal testés. |
| **2 · Jardins suspendus, niveau de référence** | Un parcours complet du départ au bilan, ennemis, checkpoints, arcs de collectibles, secret facultatif, son et commandes. | Finissable clavier/tactile/manette avec le même vocabulaire d'actions ; morts/réessais honnêtes ; aucune désynchronisation ; résultats calculés ; niveau amusant avant multiplication du contenu. |
| **3 · Transport musical** | Partition du niveau de référence, calibration et musique originale de production. | Pause/visibilité/latence ; pas de dépendance audio seule ; perf et passage au checkpoint cohérents au beat. |
| **4 · Marées puis Orage** | Deux niveaux réellement distincts, pas des simples recolorations. | Vocabulaire appris, variation et repos ; motifs atteignables ; test de chaque séquence et transitions. |
| **5 · Infini** | Fenêtre seedée de segments, difficulté et score/combo robustes. | Garanties de gaps/sauts par simulateur ; pas d'obstacle dans une réception ; tests de milliers de graines ; mémoire bornée après 30 minutes. |
| **6 · Histoire** | Exploration et trois scènes scénarisées, événements originaux, souvenirs et sauvegarde. | Pas de soft-lock, skip/reprise/sauvegarde corrects, sous-titres lisibles et narration non audio-exclusive. |
| **7 · UI / accessibilité / périphériques** | Menus finis, réglages, HUD, remappage, contrôles tactiles/manette complets. | Focus, lecteur d'écran pour menus, tailles tactiles, contraste, mouvement réduit, safe areas et tests sur matériel réel. |
| **8 · Optimisation / régression** | Mesures desktop/mobile, qualité adaptative et package de production. | Temps de frame mesuré, draw calls/textures, tests publication des ressources ; parcours `/journey` et `/immersive` toujours fonctionnels. |

Objectif initial de performance : viser 60 i/s sur le matériel de référence à préciser et mesurer ; ne pas promettre ce résultat sur tous les téléphones depuis une maquette. Scène prévisualisée : un canvas, pixel ratio borné, matériaux partagés localement, destruction explicite.

## Validation à chaque incrément

1. Build et tests Node/.NET.
2. Chargement direct de Next sans requête vers l'ancien runtime/API.
3. Navigation accueil → Next → Journey → Next ; vérification d'un seul canvas actif et de l'arrêt audio.
4. Ancienne expérience : départ, saut, pause/reprise ; `/immersive` et `/draw` demeurent accessibles.
5. Clavier, petit écran, paysage/portrait, page masquée, réessai après échec WebGL.
6. Captures et compte rendu honnête : distinguer « observé », « couvert par test » et « restant à tester ».
