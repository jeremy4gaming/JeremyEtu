# Echo v2 — étape 2 : la palette de mouvements

Statut : **première version jouable, à régler ensemble** (17/11/2026).

## Ouvrir la salle d'essai

```
cd src/MudBlazorWebAppJeremyEtu.Client
npm run build
python3 -m http.server 5182 --directory wwwroot
```

Puis `http://localhost:5182/echo2/index.html?debug` (sans `?debug` : sans le panneau de réglages).
Echo v1 reste intact à côté (`/echo`, `echo/game.html`).

Code : `Scripts/echo2/` (simulation `Sim.ts`, réglages `Tuning.ts`, salle `Room.ts`, commandes `Input.ts`,
rendu `View.ts`, panneau `DebugPanel.ts`, point d'entrée `Salle.ts`). Tests : `npm run test:echo2`.

## Commandes

Inspirées des conventions des grands jeux de plateforme 3D récents (Astro Bot, Super Mario Odyssey) : le bouton
du bas saute, celui de gauche frappe, garder saut appuyé fait planer, on se hisse en poussant vers le rebord,
Start met en pause, Select recommence ; vibrations courtes sur les moments forts.

| Action | Clavier et souris | Manette (Xbox / PlayStation) |
| --- | --- | --- |
| Courir | ZQSD / WASD ou flèches | stick gauche ou croix |
| Sauter | Espace ou K (tenir : plus haut) | A / Croix |
| Planer | garder saut appuyé en redescendant (ou rappuyer en l'air) | A / Croix tenu |
| Frapper | clic gauche, J ou X | X / Carré, ou R2 / RT |
| Se hisser au rebord | pousser vers lui, haut ou saut | idem |
| Lâcher le rebord | bas, ou s'éloigner | idem |
| Saut au mur | saut en touchant un mur en l'air | A / Croix |
| Pause | Échap ou P | Start / Options |
| Recommencer le coin | R | Select / Partage |

Vibrations : atterrissage lourd, coup porté, saut au mur (seulement à la manette, si elle vibre).
Le plané en gardant appuyé se coupe dans le panneau (« Planer en gardant saut » à 0).

## Verbes

Retenus : **courir, sauter (hauteur variable), planer, frapper, s'accrocher au bord, sauter au mur.**

Écartés exprès pour l'instant (ils reviendront seulement si un niveau en a besoin) : double saut (le plané
remplit ce rôle), sprint séparé, glissade au sol, accroupi, nage, liane, dash, attaque chargée.

## La salle d'essai

Sept coins, de gauche à droite, chacun annoncé par un titre :

1. **Course** : 30 cases de plat, repères tous les 5 (départ, freinage, demi-tour).
2. **Hauteurs** : marches de 1, 2, 3 et 4 cases (petit saut, grand saut).
3. **Vides** : 3, 5, 7 et 9 cases ; on remonte des fosses par une marche.
4. **Plané** : une tour de 6 cases, puis 16 cases de vide (impossible sans planer).
5. **Saut au mur** : un puits de 3 cases de large et 12 de haut.
6. **Rebords** : corniches de 4,4 et 8,6 cases, trop hautes pour un saut simple.
7. **Frappe** : trois mannequins, dont un sur une passerelle traversable.

Le panneau `?debug` donne : un curseur par réglage (enregistré dans le navigateur), « Copier les réglages »
(JSON à coller ici quand une séance valide), « Valeurs par défaut », un bouton par coin pour s'y rendre, l'état
et la vitesse en direct. En mode debug, la trace du saut (points bleus), la boîte du personnage, celle du coup
et la hauteur maximale de saut (pointillés) sont dessinées.

## Caméra

Retour du 17/11 : « la caméra bouge trop ». Elle est maintenant calme :
- zone morte de 1,2 case de part et d'autre du centre (les petits pas ne la bougent pas) ;
- avance de 2,5 cases dans le sens d'une course soutenue, prise et rendue en 1,2 s (plus de bascule à chaque demi-tour) ;
- hauteur calée sur le dernier sol touché (ou le rebord, le mur) : elle ne suit pas les sauts, sauf si Brin
  approche à moins de 2,2 cases du bord haut ou bas de l'écran.

Réglages dans `CAMERA` en tête de `Scripts/echo2/View.ts`.

## Réglages de départ (unités : case, seconde)

| Réglage | Valeur | Réglage | Valeur |
| --- | --- | --- | --- |
| Vitesse de course | 8,5 c/s | Saut après le bord (coyote) | 0,10 s |
| Accélération / freinage au sol | 70 / 85 c/s² | Saut mémorisé (tampon) | 0,12 s |
| Demi-tour au sol | 140 c/s² | Plané : descente / vitesse | 2,8 / 6,5 c/s |
| Contrôle / freinage en l'air | 45 / 18 c/s² | Glissade au mur | 4 c/s |
| Gravité (montée) | 55 c/s² | Saut au mur : poussée / hauteur | 8 c/s / 2,8 c |
| Hauteur de saut max / min | 3,4 / 1,1 c | Saut au mur : contrôle repris | 0,16 s |
| Gravité en chute | × 1,6 | Portée d'accroche | 0,45 c |
| Sommet : zone / gravité | 2,5 c/s / × 0,55 | Coup : durée / délai / portée | 0,14 / 0,3 s / 1,1 c |
| Chute maximale | 22 c/s | | |

Brin mesure 1,4 case de haut et 0,7 de large. Simulation à pas fixe de 1/120 s.

## Séances de réglage

À remplir avec vous : date, ce qui a changé, réglages validés (JSON copié depuis le panneau).
