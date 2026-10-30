# Horizons 2.0 — vision (GameDirector, 2026-09-25)

**Pitch.** Une descente contemplative en vue latérale 2.5D où Ysé porte la cloche de sa grand-mère et réveille les Veilleurs de pierre d'une civilisation oubliée. Un seul bouton : on charge, on s'envole, on chante sur la pierre, on plane dans les souffles. Le monde vit autour de soi (météo, faune, lumière) et se transforme sans coupure de l'aube à la nuit puis à une aube retrouvée.

**Piliers.** 1) Lisible et juste (aucun échec injuste, tout se télégraphie). 2) Expressif (figures, grind musical, plané ; maîtrise = style). 3) Vivant (monde continu, événements rares). 4) Contemplatif (Zen, aucune pression prédatrice). 5) Soigné (présentation, accessibilité, performance mesurée).

Sources : `research/mechanics.md`, `research/progression-story.md`, `research/living-world.md`, `research/presentation.md`.

## Décisions de direction (questions ouvertes des designs)

| Sujet | Décision |
| --- | --- |
| Définition d'une figure | Élargie : flip propre, grab, grind entré en l'air, cadence de grind. La glisse passive n'ouvre jamais de chaîne. |
| MVP mécaniques | Chant de pierre (grind), Saisie + variété, Souffles + aile (plané). Rejetés : wall-ride, rebonds, lianes (identité d'Alto). |
| Deuxième input « Style » | Plus tard, verrouillé jusqu'à déblocage, jamais requis. |
| Finale du Voyage | Dunes réutilisées avec palette « L'aube retrouvée » (coût faible). |
| Durée du Voyage | 5 chapitres, ~12–15 min ; ajustable par nombre d'actes. |
| Graine météo | Voyage : fixe. Libre : par partie. Pas de quotidien (aucune pression temporelle). |
| Ciel | Shader unique paramétré par uniforms (nécessaire au fondu entre biomes) ; revient sur la décision « branche ruins à la création ». |
| Zen | Pas de score/objectifs/XP, pas d'effet du vent sur la vitesse ; visuels météo conservés ; chutes sans perte. |
| Lucioles et bloom | Léger bloom autorisé, validé par capture. |
| Rendu Blazor | On reste InteractiveServer. Le HUD haute fréquence passe en DOM piloté par JS ; Razor garde les menus. |
| Monnaie, quotidien, expiration | Interdits. Déblocages cosmétiques uniquement. |

## Horizons 3.0 — refonte gameplay « Flow » (décidée 2026-09-26, prime sur les décisions ci-dessus)

Constat joueur : « je m'ennuie ». Causes : aucun enjeu, vitesse passive, terrain en boucle, plafond de figures bas, aucun danger, objectifs répétitifs, score jamais persisté.

Direction **hybride par mode** :
- **Libre = arcade flow.** Une menace (tempête de sable) poursuit le joueur ; figures, atterrissages propres et vitesse la repoussent ; la course se termine quand elle rattrape Ysé. Courses cibles 3–10 min, « encore une ». Score persisté, records, médailles, défis tirés par course, fantôme du meilleur passage.
- **Voyage = contemplatif enrichi.** Même nouveaux contrôles (pompage), terrain plus varié, dangers doux (jamais de fin de course), pas de tempête.
- **Zen = inchangé** (pas de score, pas de pertes).

Un seul bouton, sémantique révisée : **au sol, maintenir = plonger/pomper** (gagne de la vitesse en descente, en perd un peu en montée), **relâcher = saut** (plus haut si relâché au sommet d'une bosse avec de la vitesse). En l'air, inchangé (maintien = rotation, tap = grab, souffle = aile).

Chantiers : 1) Pompage/momentum ; 2) Menace/fin de course (Libre) ; 3) Mode Flow (gros combo → boost, musique, VFX) ; 4) Terrain procédural par graine + dangers (tremplins, ravins, obstacles, difficulté croissante) ; 5) Figures étendues (doubles/triples, rotation avant/arrière, enchaînements nommés) ; 6) Records & défis.

Ce qui change vs. 2.0 : une fin de course existe en Libre (juste et télégraphiée) ; le pilier « aucune pression » ne s'applique plus qu'à Zen et Voyage. Toujours interdits : monnaie, quotidien, expiration.

## Plan des vagues (fichiers disjoints par vague ; GameDirector intègre et possède `package.json`, `Journey.razor.js`)

- **R0** fait : découpage runtime (H2-000) + 4 designs.
- **R1 fondations** : physique pente (Simulation/WorldSequence), perf instancing + préchauffage (World/Scenery/Render), HUD DOM + zones sûres + settings (UiAgent : Journey.razor, CSS, Hud, Input, Camera), modules purs progression/événements/sauvegarde (ProgressionAgent), score de variété (Combo), musique à changement de biome sans coupure (Music), continuité jour/nuit + brouillard (Environment).
- **R2 cœur 2.0** : mécaniques MVP (Simulation + World + Feedback), bus d'événements + Zen + menus modes, séquences de biomes + transitions, écran titre vivant.
- **R3 contenu** : chapitres du Voyage + narration, missions/collection/succès, météo + faune + événements rares, parallaxe, résultats mis en scène, mode photo.
- **R4 polish** : QA longues sessions, mobile, accessibilité, performance, équilibrage.
