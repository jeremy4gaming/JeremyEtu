# Les jardins suspendus (`gardens()`) — conception de niveau

Statut : **proposition**, à valider avant modification de `Levels.js`.

## 1. Intention

Un acte musical de 96 BPM (un temps = 0,625 s) qui enseigne un verbe par zone, puis le fait revenir plus dur. Le joueur doit toujours savoir pourquoi il avance, et chaque zone doit avoir un rythme différent du précédent.

Principes repris des analyses de Rayman Legends et de la vidéo de référence :

1. **Une idée par zone**, présentée avant d'être exigée.
2. **Alternance calme / tension**, avec un passage calme après chaque passage tendu.
3. **Un verbe revient** dans une zone ultérieure, plus rapide ou plus dense (escalade, rebond, cadence de jets).
4. **Les récompenses se lisent** : éclats sur la route, route haute avec éclats, souvenir caché.
5. **Aucune mort injuste** : tout danger est visible au moins un temps avant.

## 2. Découpage (coordonnées de la version actuelle)

| Zone | x | Verbe | Tempo | Éléments actuels |
|---|---|---|---|---|
| A. Racines | 0 – 45 | marcher, sauter les premières épines | calme | `g0`, `g1`, `fern-step`, `fern-hop`, `root-secret`, arc d'intro, ennemis `r0` (11), `r1` (35) |
| B. Pont qui chante | 44 – 60 | sauter au tempo | rythme | `song-a/b/c` (rebords mobiles, période 2 temps), `grove-hop`, arc `song-notes` |
| C. Canopée | 60 – 110 | courant d'air, planches fragiles | tension légère | `draft-perch`, `canopy-step`, `canopy`, `leaf-a/b/c` (crumble, top 4,4), `canopy-draft` (x 57), `secret-canopy` (96, 5,5) |
| D. Vallée | 108 – 140 | ennemi armuré, saut de vallée | tension | `g4`, `valley-hop`, carapace `r4` (119), épine `thorns1` (126) |
| E. Jets de sève | 139 – 180 | lire une cadence | tension | `g5` (deux collines), `sap-jet-0/1` (143, 164, 1 temps allumé, 1 temps éteint), `gap-4-inner`, `last-song` (157, 2,9) |
| F. Bois sombre | 179 – 245 | escalade en paliers, porte gardée | calme puis tension | `g6`, `g7`, `moss-bridge`, `high-fern`, `climb-1..4` (216–221), `grove-perch` (244), `gate-grove` (232), `secret-grove` (36, 9,8) |
| G. Tronc | 241 – 282 | route en escalier | calme | `g8`, `grove-draft` (244) |
| H. Canopée haute | 282 – 345 | ressort, canon | vitesse | `g9`, `g10` (mur marqué, 313), `g11`, `peak-spring` (298), `cannon-grove` (340), `cannon-high` (355) |
| I. Finale | 345 – 478 | cadence, carapaces, vide | tension croissante | `g12`, `g13`, `g14`, `root-roof`, `great-void`, arche |

## 3. Diagnostic honnête

- **Zones A, B, C, E, F, H, I** ont déjà une idée claire et des récompenses placées.
- **Deux creux** restent faibles : D (x 120–150, un ennemi) et I (x 330–420, peu de pièges). Le creux D a été renforcé avec une luciole ; le creux I avec une cadence de jets.
- **Le rythme manque de contrastes** dans les zones où `rolling()` enchaîne des collines de 0,35 m (zones D et G). Ce sont les passages qui risquent de sembler plats.
- **Il manque une épreuve chronométrée** en fin de niveau. Elle est la seule idée de la vidéo qui n'a pas d'équivalent dans Echo.

## 4. Ce qu'il faut modifier, par ordre de priorité

1. **Zone D (vallée)** : remplacer une colline sur deux par une plateforme mobile ou une planche, pour casser la monotonie.
2. **Zone G (tronc)** : une seule section d'escalier, avec un souvenir visible derrière une planche fragile.
3. **Zone I (finale)** : garder la cadence de jets, mais ajouter une seconde carapace à rebond après le vide, pour que la fin soit plus dense que le milieu.
4. **Épreuve chronométrée** : entre x 430 et 478, trois seuils de médaille (par exemple 60 s, 50 s, 40 s). **Demande du code** (chronomètre et affichage).

## 5. Contraintes à ne pas casser (tests)

- Les lettres **S (17), I (100), L (212), E (360 et 364)** restent sur la route. `histoire` a besoin de S et I dans les 150 premières unités.
- Les trois souvenirs restent en place : `secret-grove`, `secret-canopy`, `last-song`.
- Aucun tireur ajouté dans les zones D et E : il a fait mourir le robot de test.
- Le parcours doit rester terminable sans mort, en moins de 90 s pour le robot.
- Au moins 3 checkpoints, et au moins une plateforme en route haute (`oneWay`, y > 2).
- Les ennemis au sol restent collés au sol.

## 6. Ordre de mise en œuvre

1. Zone D (une plateforme mobile remplace une colline) — test robot.
2. Zone G (escalier + souvenir) — test robot.
3. Zone I (seconde carapace à rebond) — test robot.
4. Épreuve chronométrée — code moteur, après validation du tempo.

Chaque étape passe la suite `test:journey-next` avant la suivante.
