# Echo v2 — Mécaniques du monde ouvert (API pour les niveaux)

Date : 21/11/2026. Socle du royaume ouvert (≈ 600 × 600 cases). Tout est original : noms, créatures, objets, visuels.
Les mouvements de Brin ne changent pas. Simulation pure, déterministe, testée sous Node (`tests/echo2/realm*.test.ts`,
`tests/echo2/relief.test.ts`). Types : `Scripts/echo2/MechanicTypes.ts` ; champs optionnels de `Room` (`Room.ts`).

## 1. Relief (`Heightfield.ts`)

```ts
export interface Heightfield { x; z; w; d; cell; cols; rows; heights: Float32Array }
heightfieldFrom({ x, z, w, d, cell }, (x, z) => y): Heightfield
heightAt(h, x, z): number            // bilinéaire ; NaN hors du champ
normalAt(h, x, z, out): Normal        // normale unitaire
terrainHeight(fields, x, z): number   // la plus haute surface, -Infinity si aucune
Room.terrain?: Heightfield[]
```

Règles de collision (`Slope.ts`, appelé par `Sim.ts`) :
- pente ≤ **45°** (normale.y ≥ 0,707) : sol marchable ; Brin y court à la même vitesse horizontale que sur le plat,
  colle au sol en descendant (pas de petits sauts), se pose dessus en retombant ;
- pente > 45° : **mur** pour qui avance contre elle (testé au bord avant du corps), **glissade** pour qui s'y pose
  (Brin reste en l'air et glisse le long de la pente) ; coincé immobile plus de 0,4 s au creux de deux pentes raides,
  il est considéré posé (aucun blocage possible) ;
- les boîtes gardent la priorité (une boîte plus haute que le relief porte Brin) ; un champ de hauteurs ne se traverse
  jamais (lu à chaque pas sous le centre de Brin) ;
- **rebords** : seulement sur les boîtes (poser une corniche-boîte au sommet d'une falaise de relief pour s'y accrocher) ;
- **eau** : les volumes `water` se posent au-dessus du relief (on se noie à 0,45 sous la surface, comme avant) ;
- **ombre portée** et **caméra** (occlusion, `Camera.ts`) voient le relief.

Rendu (`Relief.ts`, créé par `RealmView.ts` depuis `View.ts` pour toute salle qui a un relief) : tuiles de 32 × 32
cellules en 4 niveaux de détail (`THREE.LOD` : demi-cellule jusqu'à 70 cases, puis 1, 2 et 4 cellules jusqu'à 280 et
au-delà) ; le niveau le plus fin suit exactement la surface bilinéaire de la collision ; une jupe sous chaque bord cache
les fissures. Matière PBR en TSL (textures de `Pbr.ts`) : herbe ravivée vers le vert-jade sur le plat, terre par plaques
et sur les pentes moyennes (≈ 35° et plus), roche triplanaire au-delà de ≈ 45° et en altitude (55 à 95) ; deux échelles
contre la répétition, humidité sous la pluie ; ombres portées et reçues. **Ne pas poser une boîte de sol exactement à la
hauteur du relief** (surfaces confondues qui scintillent) : décaler de quelques centimètres.

## 2. Grand monde : partition de l'espace

Les boîtes fixes sont rangées dans une grille de 8 cases (`Broad.ts`, `Spatial.ts`) dès 64 boîtes : les collisions ne
testent que les boîtes voisines. **Les boîtes qui bougent doivent porter `live: true`** (plateformes vivantes,
rythmées, portes : les fabriques ci-dessous le font) ; les cosses (`caches[].solid`) sont reconnues seules. Si un
niveau déplace une boîte fixe à la main après coup : `invalidateBroad(room)`. Les objets à ramasser sont aussi rangés
en grille (`nearPickups`, `Broad.ts`) ; les mécaniques (quelques centaines au plus) sont parcourues en liste. Mesuré :
4 000 boîtes, simulation identique avec ou sans grille ; 2 400 pas sur un champ de 321 × 321 en quelques dizaines de ms.

## 3. Mécaniques (`Room`, champs optionnels)

| Champ | Type | Règle |
| --- | --- | --- |
| `districts` | `District { name, x, z, w, d }` | Quartiers : nom affiché en y entrant, carte, journal |
| `updrafts` | `Updraft { x, y, z, radius, height, lift? = 7 }` | En plané dans la colonne : monte vers `lift` c/s, s'éteint en haut (on y flotte) ; en chute sans planer : chute freinée |
| `cables` | `Cable { kind: 'zip' \| 'vine', a, b }` | **Tyrolienne** : s'accroche en l'air (mains à moins de 0,75 du câble), glisse vers le bout bas (jusqu'à 15 c/s), saute pour lâcher avec l'élan, s'accroupir pour tomber. **Liane** : accrochée en `a`, bout en `b` (au repos sous `a`) ; on saisit le bout en l'air, le stick balance (dans l'axe d'arrivée), sauter lâche avec la vitesse du balancement + 5 c/s vers le haut |
| `blooms` | `Bloom { x, y, z, radius? = 0,9, height? = 3,5 }` | (x, y, z) : dessus de la corolle. Rebond en retombant dessus ; enchaîner (< 1,4 s) : ×1,3 puis ×1,6 ; après une attaque plongeante ×1,4 ; plané possible ensuite |
| `currents` | `Current { x, y, z, w, h, d, flowX, flowZ, flowY? }` | Pieds dans la boîte : entraîné à (flowX, flowZ) c/s ; `flowY` : jet qui soulève |
| `rhythms` | `Rhythm` (fabrique `rhythmic(solids, box, { kind, speed?, period?, on?, offset? })`) | `turn` : plateau tournant (`speed` tours/s) qui emporte Brin ; `flip` : bascule toutes les `period` s (tremble 0,6 s avant, vide 0,9 s) ; `blink` : présente la part `on` (0,5) de chaque `period`, tremble 0,5 s avant de partir |
| `switches` | `Switch { kind: 'plate' \| 'button', x, y, z, group, time?, hold? }` | Plaque : attaque plongeante dessus (ou `hold` : se tenir dessus) ; bouton : le frapper. `time` : se relève après ce temps. Tous ceux du groupe enfoncés → drapeau `group:<n>` |
| `doors` | `Door` (fabrique `doorway(solids, box, group, lift?)`) | La boîte monte de `lift` (sa hauteur) quand le groupe est résolu ; reste ouverte (`stay: false` pour la refermer) |
| `races` | `Race { name, start, finish: { x, y, z, radius }, time }` | Toucher la borne de départ lance le chrono ; arriver à temps → drapeau `race:<n>`, record gardé ; trop tard, tombé ou relevé → raté (on peut relancer après 1,5 s) |
| `dwellers` | `Dweller { id, name, species, x, y, z, yaw, lines, quest? }` | Habitant (corps de 0,45 de rayon : Brin ne le traverse pas, ne pas le poser sur le passage) : **frapper à côté de lui** (≤ 1,8 case, Brin au sol) ouvre le dialogue ; saut ou frappe pour la réplique suivante ; Brin emporté à plus de 3,6 cases l'interrompt. Espèces : `moussin` (petit être de mousse ronde), `galet` (vieux caillou à lunettes de lichen), `flutiau` (oiseau-roseau à longues pattes), `lanternier` (gardien de lanternes, corps de bogue lumineuse) |
| `dwellers[].quest` | `Quest { kind: 'bring' \| 'find' \| 'escort', item?, count?, target?, what?, path?, ask, wait?, thanks }` | `bring` : rapporter `count` objets (`pickups` `kind: 'item'`, `item: '<nom>'`) ; `find` : s'approcher de `target` (1,5 case) puis revenir ; `escort` : il marche le long de `path` (2,4 c/s) tant que Brin reste à moins de 7 cases. Fin → drapeau `quest:<id>` |
| `guardians` | `Guardian { id, name, x, y, z, radius, hp? = 3 }` | Gardien d'arène (voir § 5). Vaincu → drapeau `guardian:<id>` |
| `objectives` | `Objective { id, title, district?, hint? }` | Journal des Gouttes de Source |
| `pickups` | `kind: 'drop'`, `objective: '<id>'`, `after?: '<drapeau>'` | **Goutte de Source** (le grand objet de collection) ; `after` : n'apparaît qu'une fois le drapeau levé (`race:0`, `quest:pepin`, `group:1`, `guardian:roc`, `trial:2`) |
| `pickups` | `kind: 'item'`, `item: '<nom>'` | Objet de quête à rapporter |
| `checkpoints` | `+ name?` | Les jalons sont des **lanternes** : s'allument au passage, servent au voyage rapide (carte du menu pause) |
| `id` | `string` | Identifiant du niveau : la progression est sauvegardée (localStorage `echo2.progress.<id>`) |

Fabriques (`Realm.ts`) : `rhythmic(solids, box, opts)` et `doorway(solids, box, group, lift?)` ajoutent la boîte (marquée
`live`) à `solids` et rendent l'entrée à pousser dans `rhythms` / `doors`.

Drapeaux posés automatiquement : `race:<n>`, `quest:<id>`, `group:<n>`, `guardian:<id>`, `trial:<n>` (défi réussi).

## 4. Journal, carte, voyage rapide, sauvegarde

- **Gouttes de Source** : compteur en haut à droite du HUD (`n / total`) ; en ramasser une affiche son titre.
- **Journal** (menu pause) : objectifs par quartier, trouvés (titre) ou restants (titre et indice) ; quêtes en cours ;
  records des courses.
- **Carte** (menu pause) : relief ombré vu de dessus, quartiers, Brin, lanternes (allumées : cliquer pour y aller),
  Gouttes trouvées, habitants.
- **Voyage rapide** : `travelTo(state, room, i)` (lanterne allumée seulement).
- **Sauvegarde** (`Progress.ts`) : objets ramassés (sauf rosée), lanternes, drapeaux, quêtes, records, gardiens,
  objets portés ; écrite à chaque progrès et à la pause.

## 5. Le gardien

Créature massive, lente et lisible : **le Grondebois** (une souche-bélier couverte de mousse, yeux d'ambre).
Endormi tant que Brin n'entre pas dans l'arène ; puis, en boucle :
1. **guette** (1,4 s, se tourne vers Brin) ;
2. **prépare sa charge** (0,9 s : se cabre, yeux qui s'allument, poussière : le signal) ;
3. **charge** en ligne droite (10 c/s ; 13 au dernier coup) jusqu'au bord de l'arène : il s'y **assomme** 3 s (dos qui
   luit) — **sauter sur son dos** (ou attaque plongeante, ou frappe) = un coup ;
4. après le 1er coup, il frappe aussi le sol après chaque charge ratée : **onde de choc** (anneau qui s'élargit à
   8 c/s) à sauter.
Le toucher hors assommé coûte une feuille. 3 coups : vaincu (drapeau `guardian:<id>`).

## 6. Ce que voit le joueur

- **HUD** (`RealmHud.ts`) : Gouttes `n / total` sous les éclats (avec eux : après un ramassage, à l'arrêt, en pause) ;
  « Goutte de Source ! » et le titre de l'objectif au centre ; nom du quartier en y entrant ; chrono de course ; jauge
  du gardien éveillé (en haut) ; invite « J · X : parler à … » près d'un habitant ; bulle de dialogue en bas (la
  réplique s'écrit). Tout est annoncé aux lecteurs d'écran.
- **Menu pause** : boutons « Carte » et « Journal » dès que la salle a des objectifs, des quartiers ou un relief
  (`Journal.ts`, `RealmShell.ts`). Manette : croix pour choisir, A valider, B revenir.
- **Rendu des mécaniques** (TSL, instancié, sans allocation par image) : `RealmParts.ts` (Gouttes, objets de quête,
  fleurs, colonnes d'air, câbles et poteaux, écume), `RealmProps.ts` (plateformes rythmées, plaques, boutons, portes,
  bornes et arrivées de course), `DwellerView.ts` (4 espèces), `GuardianView.ts`, matières `RealmLook.ts` et
  `CreatureLook.ts`. Les boîtes `live` (portes, plateformes rythmées) sont dessinées par ces modules, pas par le terrain.

## 7. Essayer

- Salle d'essai : `index.html?debug`, coin « Monde ouvert » (`RoomRealm.ts`) : colline de relief (pente de 30°, falaise
  de 60°, crête), trois fleurs, colonne d'air vers un perchoir, tyrolienne, liane, courant d'eau, plateau tournant,
  dalle qui bascule, plateforme qui clignote, énigme à deux plaques et sa loge, course, quatre habitants (quête de
  Pépin), arène du Grondebois ; six Gouttes.
- Royaume : `index.html?niveau=royaume` (`Kingdom.ts`, agent du niveau). La progression est gardée sous
  `localStorage['echo2.progress.royaume-sources']` (effacer cette clé pour repartir de zéro).

## 8. Limites connues

- Rebords accrochables : seulement sur les boîtes (pas sur le relief).
- Le plateau tournant a une collision carrée (boîte) : le dessiner rond est une approximation, garder `w = d`.
- Les câbles ne testent pas les collisions pendant la glisse : laisser leur trajet dégagé.
- Le son des nouveaux événements (`zip`, `bloom`, `bossSlam`…) n'est pas encore relié (`GameAudio.ts`, agent audio) ;
  `bloom` émet aussi `spring` (son du champignon).
