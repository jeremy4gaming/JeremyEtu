# Echo — roadmap v2 (repartir de zéro)

Date : 17 novembre 2026. Remplace [plan-plateforme.md](plan-plateforme.md) et [journal-plateforme.md](journal-plateforme.md),
gardés pour l'historique.

## Décision du 17/11 : Echo devient un jeu de plateforme 3D

Echo passe en **3D, à la troisième personne**, dans l'esprit d'Astro Bot et de Super Mario Odyssey (sans rien
leur emprunter : ni personnages, ni niveaux, ni musiques). Conséquences sur les étapes :
- étape 2 : mouvement en 3D (déplacement relatif à la caméra, ombre portée), **plus la caméra** ;
- étape 3 : Brin en 3D (le modèle de l'étape 1 et ses animations) remplace la capsule ;
- étape 4 : un kit de décor 3D (sols, plateformes, pentes, murs, décor lointain) au lieu des couches de parallaxe ;
- étapes 5 à 10 : inchangées dans leur principe ; les niveaux sont des parcours en volume.

## Pourquoi on repart de zéro

Rien dans la version actuelle ne convient : ni le mouvement, ni les niveaux, ni le visuel, ni les ennemis, ni le son.
L'erreur de la version précédente : tout construire en même temps (moteur, niveaux, boss, progression) et ne juger
le résultat qu'à la fin. Cette fois, on avance **une couche à la fois**, et chaque couche est **validée par vous,
manette ou clavier en main**, avant de passer à la suivante. Une étape non validée ne se termine pas.

Ordre retenu : le personnage, puis ce qu'il sait faire, puis comment il bouge à l'écran, puis le monde autour de lui,
puis ce qu'on y fait, puis les niveaux, le son, les boss et l'enrobage.

## Règles qui valent pour toutes les étapes

1. **Une étape = un livrable jouable ou regardable**, à une adresse précise, et une question de validation simple.
2. **Vous validez, pas les tests.** Les tests protègent ce qui est validé ; ils ne remplacent jamais un essai.
3. **On ne passe pas à l'étape suivante** tant que la précédente n'a pas reçu un « oui ».
4. **Original.** On vise la qualité et les principes d'un grand jeu de plateforme 2D (fluidité, lisibilité, générosité),
   jamais ses personnages, décors, niveaux, noms ou musiques.
5. **Un journal court** (`docs/echo/journal-v2.md`) dit où l'on en est, pour reprendre après une coupure.

## Étape 0 · Faire place nette

- **Archiver l'actuel** : le code d'Echo est conservé sur une branche `echo-v1` et retiré de `develop`.
  La page `/echo` affiche une **salle d'essai** vide : un sol, un mur, trois plateformes, une pente.
- **On garde** l'outillage du dépôt (Vite, TypeScript, Three.js, pipeline Blender, tests, hébergement Blazor),
  pas le contenu du jeu.
- **Décision à prendre ensemble** : repartir d'une simulation neuve (recommandé, puisque le ressenti ne convient pas)
  ou en récupérer des morceaux (collisions, pas fixe à 120 Hz) au cas par cas.
- **Validation** : la salle d'essai s'ouvre, rien d'autre.

## Étape 1 · Le personnage (style)

But : un héros que l'on a envie de diriger, lisible sur n'importe quel décor.

1. **Intention** : 5 mots qui le décrivent (ex. vif, malicieux, léger, bavard, maladroit) et son rôle dans le monde.
2. **Planches** : 3 propositions de silhouette très différentes (proportions, tête/corps, signe distinctif), en images.
3. **Choix et itération** : vous en choisissez une, on fait 2 ou 3 tours de retouches.
4. **Palette** : 3 à 5 couleurs, testées sur fond clair, sombre et chargé (le héros doit toujours ressortir).
5. **Fiche** : vues de face, profil et trois-quarts, expressions (content, effort, peur, victoire).

Livrable : `docs/echo/personnage.md` + les planches. **Validation : « c'est lui ».**

## Étape 2 · La palette de mouvements

But : un mouvement agréable avant tout dessin définitif. On joue avec une forme simple (capsule colorée), **en 3D**.

1. **Liste des verbes** retenus, et ceux qu'on écarte exprès. Proposition de base : courir, sauter (hauteur variable),
   planer, frapper, s'accrocher au bord, sauter au mur. Les autres viendront plus tard s'ils servent les niveaux.
   **Caméra** à la troisième personne : orbite au stick droit ou à la souris, calme, recentrage, ombre portée sous
   le héros pour juger les sauts.
2. **Réglages** chiffrés (vitesse, accélération, gravité, temps de saut, coyote time, tampon de saut), modifiables
   **en direct** dans la salle d'essai avec des curseurs (`?debug`).
3. **Séances de réglage** avec vous : on note chaque réglage validé.
4. **Salle d'essai complète** : chaque verbe y a son coin (vide à sauter, mur à remonter, rebord à attraper).

Livrable : `/echo?debug` jouable. **Validation : « ça se joue bien » au clavier et à la manette.**

### Où on en est (18/11)

Fait : salle d'essai 3D (`wwwroot/echo2/index.html?debug`), six verbes, caméra libre puis retour derrière le
héros, ombre portée, panneau de réglages, **réglages par défaut repris de Super Mario Odyssey** à l'échelle de
Brin (saut à montée tenue, plus haut en course), salle redimensionnée. Détail et sources : [mouvement.md](mouvement.md).
Retour du 17/11 : « c'est beaucoup mieux ».

### Reste à faire : affiner les verbes existants d'après Odyssey (valeurs connues)

Valeurs extraites du jeu par la communauté (constantes `PlayerConst`, wiki smo.wiki), ramenées à Brin
(1 u/image ≈ 0,525 case/s ; 1 u/image² ≈ 31,5 case/s²).

- [x] **Virage progressif** : la vitesse de rotation monte peu à peu (1/20 du maximum par image si l'écart
      au stick est sous 45°, 1/5 entre 45° et 95°), plafond de 390 à 510 °/s selon la vitesse ; rien sous 0,5°.
- [x] **Demi-tour en deux temps** : stick à plus de 95° du regard → freinage (10 images), pivot, puis départ
      avec un bonus de vitesse (17 u/image ≈ 8,9 c/s pendant 30 images ≈ 0,5 s).
- [x] **Contrôle en l'air asymétrique** : accélérer vers l'avant 0,5 u/image² (16 c/s²), freiner ou reculer
      1 u/image² (31 c/s²), tourner 0,3 u/image² (9 c/s²) ; rotation en l'air 1° puis jusqu'à 6 °/image.
- [x] **Élan en l'air** : vitesse en l'air plafonnée de 11 à 30 u/image (5,8 à 15,8 c/s) selon l'élan. `JumpInertiaRate`
      (0,7) non appliqué : d'après les mesures du wiki, l'élan au sol est conservé au saut.
- [x] **Accroche au rebord** : fenêtre de 120 à 150 u au-dessus des pieds (1,05 à 1,31 case), angle d'approche
      jusqu'à 43° ; **se déplacer le long du rebord** (70 u par pas, 10 images) ; remonter, lâcher, sauter du rebord.
- [x] **Glissade au mur** : gravité réduite (0,5 u/image² ≈ 16 c/s²) au lieu d'une vitesse plafonnée ;
      mur gardé 3 images ; pas de glissade sur un mur de moins de 120 u (1,05 case).
- [x] **Atterrissage sans perte d'élan** quand le stick reste vers l'avant (vitesse ramenée au plafond du saut).
- [x] **Tests** de chaque point ci-dessus (22 tests). Reste : séance de réglage avec vous.

### Nouveaux verbes (valeurs d'Odyssey)

Décision du 18/11 : « reprends ce qui se fait de mieux comme Mario Odyssey » ; tous faits sauf la roulade
et les sauts enchaînés (retirés : ils cassaient le plané), avec
s'accroupir (gâchettes, Maj ou E) et quatre nouveaux coins dans la salle. Le salto latéral = saut retourné.

- [ ] ~~**Sauts enchaînés**~~ retirés le 18/11 (ils cassaient la dynamique du plané).
      Valeurs gardées pour mémoire : (×3) : rebondir dans les 10 images après l'atterrissage ; 2ᵉ saut plus haut
      (impulsion 21 u/image), 3ᵉ ≈ 1,5× (impulsion 25 u/image, gravité 1,0 u/image²) ; élan requis.
- [ ] ~~**Saut en longueur, saut retourné (salto latéral), salto arrière, saut rebondi**~~ retirés le 18/11 :
      « garde seulement le saut classique ». Valeurs gardées pour mémoire ci-dessous.
- [x] ~~**Saut en longueur**~~ (accroupi en courant + saut) : vitesse 23 u/image (12 c/s), impulsion 12 u/image,
      gravité 0,48 u/image² (bas et long, ≈ 1,3 case de haut) ; enchaînable trois fois.
- [x] ~~**Saut retourné**~~ (saut pendant un demi-tour) : impulsion 32 u/image, gravité 1,0 (≈ 4,5 cases),
      9 u/image d'élan horizontal.
- [x] **Attaque plongeante** (accroupi en l'air) : chute rapide (le rebond à l'impact est retiré).
- [x] **Plongeon** (en l'air) : élan vers l'avant pour allonger un saut.
- [ ] **Roulade** : écartée (liée à la casquette dans Odyssey).

À ne pas reprendre (identité de Mario) : la casquette lancée et la capture d'ennemis. L'équivalent propre à Brin
est **sa feuille** : le plané, et peut-être plus tard un lancer de feuille.

### Ensuite

- [ ] **Séances de réglage** : noter chaque réglage validé dans [mouvement.md](mouvement.md).
- [ ] **Essai à la manette** (vibrations comprises) et au clavier-souris.
- [ ] **Validation « ça se joue bien »**, puis passage à l'étape 3.

## Étape 3 · L'animation

But : que chaque mouvement validé à l'étape 2 se voie, se ressente et se lise.

1. **Modèle** du personnage (Blender) d'après la fiche de l'étape 1.
2. **Clips** : repos, course (2 vitesses), départ et freinage, saut (montée, apex, chute), réception, plané,
   frappe, accroche, saut au mur, blessure, victoire.
3. **Transitions et poids** : anticipation, étirement et écrasement, inclinaison dans la course, petite poussière.
   Repère Odyssey : le personnage s'incline jusqu'à 20° dans les virages et suit la pente jusqu'à 45°.
4. **Lisibilité** : le joueur sait à chaque instant ce que fait le personnage, même en petit sur téléphone.

Livrable : la salle d'essai avec le héros animé. **Validation : « il est vivant ».**

### Où on en est (18/11)

Fait : le vrai Brin (étape 1) dans la salle d'essai, avec une animation par action (repos, marche, course, freinage,
accroupi, saut, plané, rebord, mur, saut en longueur, saltos, attaque plongeante, plongeon, glissade, frappe),
fondus entre poses, coups et réceptions par-dessus, bras levés au plané et au rebord. Détail : [animation.md](animation.md).
20/11 : poussière et traînées (`Effects.ts`) et élan du décollage faits ; le saut en longueur et les saltos ont été
retirés entre-temps (un seul saut). Reste : **validation « il est vivant »**.

## Étape 4 · Le graphisme du monde

But : un premier monde dont le style est arrêté, sans encore de niveau.

1. **Planches d'ambiance** : 3 directions pour le premier monde (lumière, palette, matières, profondeur).
2. **Règles de lisibilité** : ce qui est jouable (sol, plateformes, dangers) contraste toujours avec le décor.
3. **Kit 3D** : sol, bords, plateformes, pentes, murs, décor lointain (relief, ciel), éléments de premier plan.
   Repères Odyssey : on glisse sur une pente au-delà de 26° (jusqu'à 10° pour s'arrêter) ; l'ombre portée se
   projette jusqu'à 4 000 u (≈ 35 cases) sous le héros.
4. **Scène de démonstration** : la salle d'essai habillée avec ce kit.

Livrable : la salle d'essai habillée. **Validation : « je veux jouer là-dedans ».**

## Étape 5 · Le gameplay du monde

But : ce que l'on fait dans ce monde, en dehors de courir.

1. **2 ennemis** au plus pour commencer, chacun avec un seul comportement clair et un moyen évident de le battre.
2. **Ce qu'on ramasse** et pourquoi (score, vies, secrets) : une seule boucle simple.
3. **1 ou 2 éléments de décor actifs** (ressort, plateforme qui bouge…), choisis pour servir le mouvement validé.
   Repères Odyssey pour les **dégâts** : petit bond de recul (12 u/image ≈ 6 c/s, poussée 2 u/image), commandes
   rendues après 45 images (0,75 s), invincibilité de 240 images (4 s), 120 images (2 s) après une chute dans le vide ;
   **rebond sur un ennemi** : impulsion 20 u/image (25 si saut gardé).
4. **Arène d'essai** pour chaque élément.

Livrable : salles d'essai par élément. **Validation : « c'est amusant tout seul, même sans niveau ».**

## Étape 6 · Le premier niveau

Pris d'avance le 20/11 (à la demande) : « Le Bois des Sources », monde forêt et eau, voir
[niveau-foret.md](niveau-foret.md). **En attente : validation « je le refais par envie ».**

But : un niveau de 2 à 3 minutes, fini et poli, qui donne envie de le refaire.

1. **Tracé sur papier** : sections, rythme (calme, tension, calme), une idée par section, présentée puis variée.
2. **Version grise** jouable, essais, corrections.
3. **Habillage** avec le kit de l'étape 4, éclats qui dessinent les sauts, secrets.
4. **Polissage** : caméra, points de contrôle, morts jamais injustes.

Livrable : le niveau. **Validation : vous le refaites trois fois de suite par envie.**

## Étape 7 · Le son et la musique

1. **Bruitages** de chaque verbe et de chaque élément (pas, saut, réception, frappe, ramassage…).
2. **Musique** du monde : une ambiance, une boucle de niveau, une montée pour les moments tendus.
3. **Mixage** et réglages de volume.

**Validation : écouté au casque et sur téléphone.**

## Étape 8 · Le boss du premier monde

Un boss à 2 ou 3 phases, chaque attaque annoncée, une seule façon claire de le toucher par phase.
**Validation : on le bat, on a envie de le rebattre.**

## Étape 9 · L'enrobage

Fait en avance (18/11, à la demande) : **menu des commandes** (clavier et souris, manette, écran tactile ; touches
réattribuables) et **HUD épuré** inspiré d'Odyssey : éclats et souvenirs en haut à gauche, vie (pousse à trois
feuilles) en haut à droite, affichés seulement quand ils servent (après un ramassage ou un coup, Brin immobile, pause) ;
écran de pause avec bilan (Reprendre, Commandes, Recommencer le coin). Pour le faire vivre, la salle d'essai a déjà
une version minimale de l'étape 5 : lignes d'éclats, 3 souvenirs, une feuille de vie perdue par chute dans le vide
(à zéro, Brin se relève vie pleine). Aide détaillée et bouton « Commandes » permanents : seulement avec `?debug`.
20/11 : le menu devient **Options**, avec un onglet **Affichage** comme les jeux récents : compteur d'images (images/s,
ou détaillé : temps d'image et « 1 % low »), limite d'images/s (30, 60, 120, aucune), préréglage de qualité (basse :
sans ombres, moyenne, haute, ultra : finesse, ombres, densité des particules), échelle de rendu (50 à 100 %), effets,
champ de vision (40 à 75°), HUD (automatique, toujours, masqué).

Menu ou galerie d'entrée, écran de fin de niveau, sauvegarde, réglages (touches, volume, sensibilité et inversion
de la caméra, accessibilité), contrôles tactiles. **Validation : on lance le jeu sans explication et on s'y retrouve.**

## Étape 10 · Les mondes suivants

Pour chaque nouveau monde, on reprend les étapes 4 à 8 avec une idée de jeu propre à ce monde.
Le personnage, ses mouvements et l'enrobage ne bougent plus, sauf nouveau verbe décidé ensemble.

## Récapitulatif

| Étape | Livrable | Question de validation |
| --- | --- | --- |
| 0 | Salle d'essai vide, ancien jeu archivé | Ça s'ouvre ? |
| 1 | Fiche du personnage | C'est lui ? |
| 2 | Mouvements réglables en direct | Ça se joue bien ? |
| 3 | Héros animé | Il est vivant ? |
| 4 | Salle d'essai habillée | Je veux jouer là-dedans ? |
| 5 | Ennemis et éléments | C'est amusant tout seul ? |
| 6 | Premier niveau | Je le refais par envie ? |
| 7 | Son et musique | Ça sonne bien ? |
| 8 | Premier boss | Je veux le rebattre ? |
| 9 | Menus, sauvegarde, tactile | Je m'y retrouve seul ? |
| 10 | Mondes suivants | (étapes 4 à 8 par monde) |
