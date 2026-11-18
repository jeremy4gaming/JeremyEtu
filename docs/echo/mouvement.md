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

Conventions des grands jeux de plateforme 3D (Super Mario Odyssey en tête) : stick gauche pour courir (relatif à la
caméra, petite inclinaison = marche), stick droit pour la caméra, bouton du bas pour sauter, gâchettes pour
s'accroupir (comme ZL/ZR), bouton de gauche pour frapper.

| Action | Manette (Xbox / PlayStation) | Clavier et souris |
| --- | --- | --- |
| Courir | stick gauche (ou croix) | ZQSD / WASD |
| Caméra | stick droit | souris (cliquer dans le jeu pour la capturer), sinon flèches |
| Recentrer la caméra | LB / L1 | C |
| Sauter | A / Croix (tenir : plus haut) | Espace ou K |
| S'accroupir | LT ou RT / L2 ou R2 | Maj ou E |
| Frapper | X / Carré ou Y / Triangle | clic gauche (souris capturée), J ou X |
| Pause / recommencer le coin | Start / Select | Échap ou P / R |

| Acrobatie | Comment |
| --- | --- |
| Saut en longueur | accroupi en pleine course, puis saut |
| Salto arrière | accroupi presque à l'arrêt, puis saut |
| Salto latéral | demi-tour brusque en courant, puis saut pendant le freinage |
| Attaque plongeante | accroupi en l'air ; sauter juste après l'impact : saut rebondi |
| Plongeon | frapper pendant l'attaque plongeante (ou accroupi + frappe en l'air) ; finit en glissade |
| Plané | garder saut appuyé en redescendant |
| Rebord | s'y accroche en tombant face à lui ; le longer au stick ; pousser vers lui pour monter ; sauter pour bondir ; accroupi ou s'éloigner pour lâcher |
| Saut au mur | contre un mur en l'air, sauter |

Vibrations courtes à la manette : atterrissage lourd, coup porté, saut au mur.

## Verbes

Retenus (18/11) : **courir (virage progressif, demi-tour en deux temps), sauter (hauteur selon l'appui et
l'élan), saut en longueur, saltos arrière et latéral, s'accroupir, attaque plongeante et saut
rebondi, plongeon et glissade, planer, frapper, rebord (accroche, déplacement, montée, saut), glissade et saut au mur.**

Écartés : sauts enchaînés (retirés le 18/11 : ils cassaient la dynamique du plané), roulade et lancer de casquette, capture d'ennemis (identité de Mario) ; nage, liane, mât (plus tard si un
niveau en a besoin). L'équivalent de la casquette chez Brin est sa feuille (plané ; lancer de feuille à étudier).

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

Mesurée pour les sauts d'Odyssey ramenés à Brin. Dix coins, le long d'un chemin :

1. **Course** : esplanade de 42 × 20 cases, poteaux tous les 5.
2. **Hauteurs** : 0,75, 1,5 et 2,25 cases, puis 3,25 (seulement en s'accrochant au bord).
3. **Vides** : 2, 3, 4 et 5 cases (5 : en courant).
4. **Plané** : tour de 4,5 cases en marches de 1,5, puis 12 cases de vide.
5. **Saut au mur** : deux murs face à face, 3 cases d'écart, 9 de haut.
6. **Rebords** : corniches de 3,4 et 6,8 cases.
7. **Frappe** : trois mannequins, dont un sur une estrade.
8. **Saut en longueur** : 9 cases de vide (un saut normal en course fait environ 5).
9. **Saltos** : une corniche de 4,2 cases (salto : 4,5).
10. **Attaque plongeante** : plaques à enfoncer, au sol et sur un bloc, puis une corniche de 4,4 cases à atteindre
    par le saut rebondi (4,7).

Le panneau `?debug` : un curseur par réglage (enregistré dans le navigateur), « Copier les réglages »,
« Valeurs par défaut », un bouton par coin, l'état et la sorte de saut en direct, la trace du saut.

## Réglages par défaut : ceux de Super Mario Odyssey, à l'échelle de Brin

Source : constantes `PlayerConst` du jeu (extraites par la communauté) et wiki smo.wiki. Mario mesure 160 unités
et le jeu tourne à 60 images/s : 1 u/image = 0,525 case/s, 1 u/image² = 31,5 case/s². Chaque valeur est rappelée en
commentaire dans `Scripts/echo2/Tuning.ts`.

| Verbe | Réglage (Brin) | Origine (Odyssey) |
| --- | --- | --- |
| Course | 7,35 c/s ; 3/14 à 14/14 selon le stick | NormalMaxSpeed 14, MinSpeed 3 |
| | pleine vitesse en 0,67 s, arrêt en 0,17 s | NormalAccelFrame 40, NormalBrakeFrame 10 |
| | au-dessus du plafond : −3,7 c/s² | 7/60 u/image² |
| Virage | rotation jusqu'à 390 °/s, qui monte de 1/20 (écart < 45°) ou 1/5 (45 à 95°) par image | RoundLimitDegree 6,5 ; RoundAccelFrame |
| Demi-tour (> 95°) | freinage, pivot, relance à 8,9 c/s pendant 0,5 s | BrakeFrame 10 ; RunAfterTurnSpeedMax 17, Frame 30 |
| Accroupi | marche à 1,8 c/s, la vitesse fond de 5 % par image | SquatWalkSpeed 3,5 ; SquatBrakeRate 0,95 |
| Saut simple | 0,92 c (appui) à 2,26 c (gardé), × 1,21 en course | 105 / 258 / 312 u ; ExtendFrame 10 |
| Gravité | 47,25 c/s², la même en chute ; chute max 18,4 c/s | JumpGravity 1,5 ; FallSpeedMax 35 |
| En l'air | avant 15,75, freiner 31,5, dévier 9,45 c/s² ; vitesse 5,8 à 15,75 c/s ; frottement 0,99/image | JumpAccelFront 0,5, Back 1, Turn 0,3 ; JumpMoveSpeed 11–30 ; FrictionAir |
| Saut en longueur | 12,1 c/s vers l'avant, 6,3 c/s vers le haut, gravité 15,1 c/s² (≈ 10 cases) | LongJumpSpeed 23, JumpPow 12, Gravity 0,48 |
| Saltos | 16,8 c/s, gravité 31,5 c/s² (≈ 4,5 cases) ; arrière : recul 2,6 c/s ; latéral : 4,7 c/s | SquatJump / TurnJump Power 32, Gravity 1 |
| Attaque plongeante | suspension 0,25 s, chute à 23,6 c/s, immobile 0,4 s | HipDropSpeed 45, LandCancelFrame 24 |
| Saut rebondi | 21 c/s (≈ 4,7 cases), dans les 0,5 s après l'impact | JumpHipDropPower 40, PermitEndFrame 30 |
| Plongeon | 13,9 c/s vers l'avant, puis glissade de 0,75 s | DiveStartSpeed 26,5 ; HeadSlidingBrakeFrame 45 |
| Glissade au mur | gravité 15,75 c/s², sur un mur d'au moins 1,05 case | GravityWallSlide 0,5 ; WallHeightLowLimit 120 |
| Saut au mur | 12,1 c/s, gravité 29,9 c/s² (≈ 2,4 cases), poussée 4,5 c/s, commandes bloquées 0,42 s | WallJumpPower 23, Gravity 0,95, HSpeed 8,6, Invalidate 25 |
| Rebord | sommet entre 1,05 et 1,31 case au-dessus des pieds, face au mur (43°) ; longé à 3,7 c/s ; montée 0,33 s | WallCatchHeight 120–150, Degree 43, MoveSpeed 70/10 ; ClimbStartFrame 20 |
| Saut après le bord / mémorisé | 0,10 / 0,08 s | 6 / 5 images |

Propres à Brin (sans équivalent) : plané (descente 2,6 c/s, vitesse 6 c/s), frappe (0,16 s, délai 0,3 s, portée
1,2 c), caméra (distance 8 c, angle 22°, libre 1 s puis retour en 0,6 s).

Pas encore repris : le léger retard de la direction de la vitesse sur le regard dans les virages, les pentes
(étape 4), la hauteur réduite du corps accroupi.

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
- 18/11 : « continue, travaille les actions du personnage, reprends ce qui se fait de mieux comme Mario Odyssey » →
  affinages (virage, demi-tour, contrôle en l'air, mur, rebord) et nouveaux verbes (sauts enchaînés, saut en
  longueur, saltos, accroupi, attaque plongeante, plongeon), quatre nouveaux coins.
- 18/11 : « retire les triples sauts, ça casse la dynamique de planer » → sauts enchaînés retirés (et leur coin) :
  un seul saut, que l'on prolonge en plané en gardant le bouton.
- 18/11 : « garde seulement le saut classique, pas de triple saut ni de saut spécifique quand on fait demi-tour » →
  saut en longueur, saltos arrière et latéral, et saut rebondi retirés : accroupi, en courant, pendant un demi-tour
  ou après l'attaque plongeante, le bouton donne le saut classique. Coins « Saut en longueur » et « Saltos » retirés
  (la salle en a huit). Les tableaux ci-dessus gardent leurs valeurs pour mémoire.
- 18/11 : « on ne peut pas bouger la caméra librement avec la souris » → la capture de la souris peut être refusée par
  le navigateur (alors la souris ne faisait rien), et la caméra revenait derrière Brin 1 s après. Désormais : glisser
  bouton gardé (gauche ou droit) tourne la caméra même sans capture ; placée à la souris, elle reste où le joueur
  l'a mise jusqu'au recentrage (C) ou au stick / aux flèches, qui gardent le retour automatique après le délai.
- 18/11 : « tourner la caméra librement sans modifier la direction du personnage, comme Mario Odyssey » → tant que
  le stick gauche reste tenu dans la même direction (à 25° près), Brin garde son cap dans le monde quand la caméra
  tourne (souris, stick droit ou retour automatique) ; le repère de la caméra est repris au relâchement du stick ou à
  un changement net de direction (`createSteering` dans `Camera.ts`).
  Correctif (« ZQSD ne fonctionne plus, je ne tourne pas ») : seules les rotations données par le joueur (souris,
  stick droit, flèches ; `rig.turned`) sont neutralisées ; le suivi automatique compte de nouveau, donc Q ou D tenus
  font tourner Brin en rond au lieu de le faire filer tout droit.
- 18/11 : « un menu de touches pour clavier souris, manette et mobile » → bouton **Commandes** (et dans l'écran de
  pause) : un onglet par appareil. Clavier et souris : deux touches par action, réattribuables (y compris les boutons
  de la souris), sensibilité et inversion de la souris. Manette : boutons réattribuables (sticks et croix fixes),
  sensibilité et inversion du stick droit, vibrations. Écran tactile : joystick qui naît sous le pouce (moitié
  gauche), glisser pour la caméra (moitié droite), boutons Sauter / Frapper / Accroupi / Caméra / Pause ; affichage
  automatique, taille, opacité, sensibilité, mode gaucher. Une touche réattribuée est retirée de l'action qui l'avait
  (c'est signalé) ; réglages gardés dans le navigateur ; le menu se pilote aussi à la manette. L'aide en bas de
  l'écran suit les attributions. Fichiers : `Bindings.ts` (logique pure, testée), `ControlsMenu.ts`, `Touch.ts`.
