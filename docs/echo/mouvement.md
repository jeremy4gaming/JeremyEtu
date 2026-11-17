# Echo v2 — étape 2 : la palette de mouvements (3D)

Statut : **salle d'essai 3D jouable, à régler ensemble** (17/11/2026).

Historique : une première salle en 2D (commits `41618e5` à `2d85332`) a servi à poser les verbes, la caméra
calme et les commandes ; le 17/11, Echo est passé en **3D à la troisième personne**, dans l'esprit d'Astro Bot et de
Super Mario Odyssey (voir la décision dans [roadmap-v2.md](roadmap-v2.md)). La salle 3D la remplace.

## Ouvrir la salle d'essai

```
cd src/MudBlazorWebAppJeremyEtu.Client
npm run build
python3 -m http.server 5182 --directory wwwroot
```

Puis `http://localhost:5182/echo2/index.html?debug` (sans `?debug` : sans le panneau de réglages).
Echo v1 reste intact à côté.

Code : `Scripts/echo2/` — simulation `Sim.ts`, caméra `Camera.ts`, réglages `Tuning.ts`, salle `Room.ts`,
commandes `Input.ts`, rendu Three.js `View.ts`, panneau `DebugPanel.ts`, point d'entrée `Salle.ts`.
Tests : `npm run test:echo2`.

## Commandes

Conventions des grands jeux de plateforme 3D : stick gauche pour courir (relatif à la caméra, petite inclinaison
= marche), stick droit pour la caméra, bouton du bas pour sauter, bouton de gauche pour frapper.

| Action | Manette (Xbox / PlayStation) | Clavier et souris |
| --- | --- | --- |
| Courir | stick gauche (ou croix) | ZQSD / WASD |
| Caméra | stick droit | souris (cliquer dans le jeu pour la capturer), sinon flèches |
| Recentrer la caméra derrière Brin | LB / L1 ou LT / L2 | C |
| Sauter | A / Croix (tenir : plus haut) | Espace ou K |
| Planer | garder saut appuyé en redescendant | idem |
| Frapper | X / Carré, ou RT / R2 | clic gauche (souris capturée), J ou X |
| Se hisser au rebord | pousser vers lui, ou sauter | idem |
| Lâcher le rebord | s'éloigner du mur | idem |
| Saut au mur | saut en touchant un mur en l'air | idem |
| Pause | Start / Options | Échap ou P |
| Recommencer le coin | Select / Partage | R |

Vibrations courtes à la manette : atterrissage lourd, coup porté, saut au mur.

## Verbes

Retenus : **courir (analogique, dérapage au demi-tour), sauter (hauteur variable), planer, frapper,
s'accrocher au bord, sauter au mur.**

Écartés pour l'instant (ils reviendront si un niveau en a besoin) : double saut (le plané remplit ce rôle),
accroupi et saut en longueur, roulade, plongeon, attaque au sol plongeante, nage, liane, déplacement le long
d'un rebord.

## Caméra

À la troisième personne, réglée calme :
- **libre** dès que le joueur l'oriente (stick droit ou souris, non inversée) : elle reste où il l'a mise ;
- **puis retour derrière Brin**, vers où il regarde, après 1 s sans y toucher (« Caméra libre pendant »), en
  0,6 s environ (« Durée du retour »), angle de départ compris ; elle attend seulement tant que Brin court vers
  elle (sinon les commandes, relatives à la caméra, tourneraient sous les doigts) ; recentrage immédiat sur un bouton ;
- sa hauteur suit le sol où Brin se pose (ou le rebord, le mur), pas ses sauts ; elle ne monte pendant un saut
  que si la tête dépasse 3,5 cases au-dessus du point visé ;
- une ombre ronde juste sous Brin indique où il va retomber.

## La salle d'essai

Mesurée pour le saut d'Odyssey ramené à Brin (2,26 cases à l'arrêt, 2,73 en courant, environ 5 de long) :

1. **Course** : une esplanade de 42 × 20 cases, poteaux tous les 5.
2. **Hauteurs** : 0,75, 1,5 et 2,25 cases (saut complet), puis 3,25 (seulement en s'accrochant au bord).
3. **Vides** : 2, 3, 4 et 5 cases au-dessus d'une fosse (5 : en courant).
4. **Plané** : une tour de 4,5 cases en marches de 1,5, puis 12 cases de vide.
5. **Saut au mur** : deux murs face à face, 3 cases d'écart, 9 de haut ; on entre par le côté.
6. **Rebords** : corniches de 3,4 et 6,8 cases.
7. **Frappe** : trois mannequins, dont un sur une estrade de 1,5.

Le panneau `?debug` : un curseur par réglage (enregistré dans le navigateur), « Copier les réglages »,
« Valeurs par défaut », un bouton par coin, l'état et la vitesse en direct, la trace du saut.

## Réglages par défaut : ceux de Super Mario Odyssey, à l'échelle de Brin (17/11)

Le saut suit le modèle d'Odyssey : une impulsion qui donne le saut minimal ; tant que le bouton est gardé, la montée
continue à vitesse constante (au plus ≈ 0,15 s) jusqu'au saut maximal ; puis la même gravité en montée et en chute.
En pleine course, les deux hauteurs sont multipliées par 1,21.

| Réglage | Valeur | Origine dans Odyssey |
| --- | --- | --- |
| Vitesse de course | 7,35 c/s | 14 u/image |
| Accélération / freinage au sol | 11 / 44 c/s² | pleine vitesse en 40 images, arrêt en 10 |
| Demi-tour | 44 c/s² | freinage, puis repart |
| Rotation au sol / en l'air | 450 / 360 °/s | 6,5 à 8,5 / 6 °/image |
| Contrôle / freinage en l'air | 16 / 4 c/s² | 0,5 u/image² ; frottement 0,99 par image |
| Gravité (montée et chute) | 47,25 c/s² | 1,5 u/image² |
| Saut à l'arrêt : appui / gardé | 0,92 / 2,26 c | 105 / 258 u |
| Saut en pleine course | × 1,21 (2,73 c) | 312 u |
| Chute maximale | 18,4 c/s | 35 u/image |
| Saut après le bord / mémorisé | 0,10 / 0,08 s | 6 / 5 images |
| Saut au mur : poussée / hauteur / commandes bloquées | 4,5 c/s / 2,43 c / 0,42 s | 8,6 et 23 u/image, 25 images |

Sans équivalent dans Odyssey (gardés) : plané (descente 2,6 c/s, vitesse 6 c/s), glissade au mur (4 c/s),
portée d'accroche (0,45 c), frappe (0,16 s, délai 0,3 s, portée 1,2 c), caméra (distance 8 c, angle 22°,
stick 160 °/s, souris 0,25 °/px, libre 1 s puis retour en 0,6 s).

Les réglages enregistrés dans le navigateur avant ce changement ne sont pas repris (nouvelle clé).

## Repères : Super Mario Odyssey (valeurs extraites du jeu par la communauté)

Sources : constantes du joueur (`PlayerConst`, décompilées : https://pastebin.com/raRJaE8a) et mesures du wiki
https://smo.wiki (pages Running, Jump, Unit). Le jeu tourne à 60 images/s ; Mario mesure 160 unités
(`Tall`), Brin 1,4 case : 1 case ≈ 114 unités. Conversions ci-dessous à l'échelle de Brin.
Aucune valeur de **caméra** n'est publiée (paramètres propres à chaque niveau, non documentés) ; **Astro Bot** :
aucune donnée publique (jeu fermé, seulement des conférences sur le design).

| Grandeur | Odyssey (brut) | À l'échelle de Brin | Echo actuel |
| --- | --- | --- | --- |
| Vitesse de course | 14 u/image | 7,35 c/s | 8 c/s |
| Temps pour l'atteindre | 40 images | 0,67 s (≈ 11 c/s²) | 0,18 s (45 c/s²) |
| Freinage | 10 images | 0,17 s (≈ 44 c/s²) | 60 c/s² |
| Rotation en course | 6,5 à 8,5 °/image | 390 à 510 °/s | 900 °/s |
| Rotation en l'air | 6 °/image | 360 °/s | 360 °/s |
| Gravité (montée et chute) | 1,5 u/image² | 47 c/s², identique en chute | 50 c/s², × 1,6 en chute |
| Saut : impulsion | 17 à 19,5 u/image | 8,9 à 10,2 c/s | |
| Saut : maintien du bouton | vitesse constante jusqu'à 10 images | | gravité réduite au sommet |
| Saut à l'arrêt : min / max | 105 / 258 u | 0,92 / 2,26 c | 1,1 / 3,2 c |
| Saut en pleine course : max | 312 u | 2,73 c | 3,2 c |
| Chute maximale | 35 u/image | 18,4 c/s | 24 c/s |
| Saut après le bord (coyote) | 6 images | 0,10 s | 0,10 s |
| Saut mémorisé | 5 images | 0,08 s | 0,12 s |
| Contrôle en l'air (avant / arrière) | 0,5 / 1 u/image² | 16 / 31 c/s² | 28 c/s² |
| Saut au mur : vertical / horizontal | 23 / 8,6 u/image | 12 / 4,5 c/s (≈ 2,4 c de haut) | 2,8 c, 7 c/s |
| Saut au mur : commandes bloquées | 25 images | 0,42 s | 0,18 s |

À retenir : Mario démarre lentement (0,67 s), tourne moins vite, saute moins haut qu'Echo aujourd'hui, avec une
gravité égale en montée et en chute ; le saut tenu prolonge la montée à vitesse constante au lieu d'adoucir le sommet ;
il saute plus haut en pleine course.

## Séances de réglage

À remplir avec vous : date, ce qui a changé, réglages validés (JSON copié depuis le panneau).

- 17/11 (2D) : « la caméra bouge trop » → caméra calme ; « inspire-toi des meilleurs jeux 3D » → commandes
  revues ; puis passage à la 3D.
- 17/11 (3D) : « la caméra ne suit pas comme Astro Bot / Mario Odyssey » → caméra libre quand on la bouge, puis
  retour derrière Brin, vers où il regarde.
- 17/11 (3D) : « applique par défaut les réglages de Mario Odyssey » → valeurs et modèle de saut d'Odyssey,
  salle redimensionnée.
