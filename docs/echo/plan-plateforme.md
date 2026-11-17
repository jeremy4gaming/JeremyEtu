# Echo — plan de montée en gamme (plateforme 2D de grande production)

Date : 13 novembre 2026. Ce plan part des trois niveaux existants (Jardins, Marées, Orage) et décrit, tâche par
tâche, comment amener Echo au niveau d'exigence d'un grand jeu de plateforme 2D du genre de Rayman Legends :
mouvement fluide, niveaux à idée unique, mise en scène, boss, progression.

Il est écrit pour être exécuté par des modèles moins capables : chaque tâche donne les fichiers, les types, les
étapes, les tests et le critère de fin. Un exécutant ne doit jamais avoir à deviner une décision de conception.

**Limite inchangée** (voir [references.md](references.md) et [legends-parity.md](legends-parity.md)) : on reprend
des mécaniques et des principes, jamais un personnage, un décor, un tracé de niveau, un nom ou une musique d'un jeu
existant. Tout ce qui est nommé ici (Sile, Ronceur, Vanne-mère, etc.) est original.

---

## État d'avancement (15 novembre 2026)

**Les trois niveaux v6 sont dans la galerie** (`?level=jardins`, `marees`, `orage`) ; les versions 5 restent jouables
par `?level=jardins5`, `marees5`, `orage5`. Chaque niveau v6 est écrit avec le constructeur au curseur
`levels/Draft.ts`, met ses verbes sur le chemin principal et a son boss à trois phases. Le robot `landingBot` finit les
six niveaux sans mort, et depuis chacun de leurs jalons ; 267 tests `test:echo`, typage, lint et `test:stack` passent.

| Niveau v6 | Fichier | Longueur, robot | Idée et sections | Boss |
| --- | --- | --- | --- | --- |
| Jardins | `levels/GardensV6.ts` | 475 m, 89 s | pente et liane : orée, souches, racine à glisser, ravines à lianes, tronc, grande glissade, fuite des ronces | Gardien-racine (`gardien-v6`, 7 PV) |
| Marées | `levels/TidesV6.ts` | 563 m, 115 s | l'eau : port, bassins à courant, Sauteurs, roue à aubes, conduites, canal, récif, crue verticale | Vanne-mère (`vanne-mere`, 8 PV) |
| Orage | `levels/StormV6.ts` | 589 m, 102 s | vent et foudre : vent de dos, rafales, paratonnerres et ponts d'éclairs, verglas, nuit d'éclairs, tour, mur d'orage, gouffre | Cœur de l'orage (`coeur-orage`, 8 PV) |

Écarts assumés : niveaux de 475 à 590 m (denses plutôt que longs, au lieu de 650 à 750 m) ; la corniche « de marée
haute » n'est pas réservée à la marée haute (le rétablissement la rend toujours accessible) ; les boss de Marées et
d'Orage empruntent le modèle du Gardien, teinté ; la phase « eau dans l'arène » de la Vanne-mère et l'ascension finale
du Cœur ne sont pas faites. L'eau, la crue et le vent sont dessinés (`worldview/Water.ts`, `Animate.ts`).
`?mute` lance le jeu en silence. **Rien de tout cela n'a encore été joué par un humain** : c'est la prochaine porte.

Tableau détaillé des briques (état au 13 novembre, toujours valable) :

| Tâche | État | Écart avec ce plan |
| --- | --- | --- |
| A2 vérificateur de niveau | fait (`levels/Lint.ts`) | règles `warn` (jalons, plats) : 11/10/10 avertissements connus, test en cliquet. Un éclat de Jardins hors de la matière corrigé |
| B1 pentes, B2 peau de terrain | faits ; vus en capture dans `jardins6` | palettes Marées/Orage écrites mais non vues (aucun de leurs niveaux n'a de pente) |
| B3 glissade, B4 accroche, B5 lianes, B6 eau et marée, B7 vent et plateformes commandées | fait côté simulation | pas de clips, sons, ni modèles (liane, eau) ; bouton Bas mobile non ajouté |
| B8 frappes en mouvement | fait, sauf le ralentissement de chute | la chute freinée du coup aérien cassait les sauts de Marées : abandonnée |
| C1/C2 caméra | fait et vu en capture (boss) | pas de regard haut/bas |
| D1 jalons/arrivée/fosses | fait | |
| D4 miroir | **abandonné** | un niveau inversé n'est pas jouable (boss au départ, portes, poursuites) ; la variante K4 devient un défi chronométré du même niveau |
| D5 `flightPath` | fait | non utilisé dans un niveau |
| D2 salles secrètes, D3 poursuite verticale | faits | portes franchies en pressant Haut ; pas de fondu ; deux salles dans `jardins6` |
| F1, F2 six ennemis, F3 boss en script | fait côté comportement | art provisoire (modèles empruntés) ; blocs de glace non transformés en plateformes |
| F4 boss Vanne-mère et Cœur de l'orage | phases faites : arène inondée (`flood`), boss qui s'élève et tire visé (`rise`, `aim`) | modèles propres manquants (Gardien teinté) ; le Cœur plane au lieu d'une ascension en tour |
| I poursuites v2 | élastique, vertical, décor qui cède : fait | poursuivants modélisés et musique de poursuite non faits |
| K1 à K3, K5 | données, cumul, règles de déblocage, coût de la mort : fait | clé de sauvegarde inchangée (extension compatible) ; étoiles inchangées ; **galerie pas encore verrouillée** ; compteur de cages `n/10` ajouté au HUD |
| E : Jardins v6 grise faite (`?level=jardins6`), en attente d'essai humain ; G, H niveaux v6 ; J finales ; K4, K6 ; L, M ; N | **non faits** | niveaux, art, animations, audio et coopération demandent essais humains et création artistique |

---

## 1. Mode d'emploi pour l'exécutant

### 1.1 Règles à respecter à chaque tâche

1. **Une tâche = un changement cohérent.** Ne pas mélanger deux tâches. Ne pas commencer une tâche dont les
   dépendances (ligne « Dépend de ») ne sont pas terminées.
2. **Lire avant d'écrire.** Ouvrir tous les fichiers listés dans « Fichiers » avant de modifier quoi que ce soit.
3. **La simulation reste pure.** Rien dans `Scripts/echo/game/simulation/`, `Simulation.ts`, `Foes.ts`, `levels/`
   n'importe Three.js ni ne touche au DOM. C'est ce qui permet aux tests Node de jouer un niveau entier.
4. **La simulation reste déterministe.** Pas de `Math.random()`, pas de `Date.now()`. Le temps est `state.time`,
   le pas est `FIXED_STEP = 1/120` s.
5. **Tout nouveau champ de niveau est facultatif** (`?:`) pour que les niveaux et tests existants compilent.
6. **Tout réglage chiffré va dans `simulation/Tuning.ts`** (objets `PLAYER` et `MOVES`), jamais en dur dans la
   logique. Les valeurs données ici sont des points de départ à régler en jeu.
7. **Limites de qualité du dépôt** : fichier ≤ 500 lignes, complexité d'une fonction ≤ 15. Si une fonction grossit,
   la découper comme le fait déjà `simulation/Control.ts` (une petite fonction par étape).
8. **Chaque nouveau fichier de test doit être ajouté au script `test:echo`** de `package.json`, sinon
   `tests/tooling/test-manifest.test.ts` échoue.
9. **Ne pas toucher** à `Scripts/journey/`, `Scripts/immersive/`, ni aux pages hors `Pages/Echo/`.
10. **Messages de commit** en français, au format existant : `Echo : <ce qui change>`.
11. **Ne jamais affaiblir un test pour le faire passer.** Si un test existant échoue, soit le code est faux, soit
    la tâche dit explicitement de mettre le test à jour.

### 1.2 Commandes (depuis `src/MudBlazorWebAppJeremyEtu.Client/`)

| But | Commande |
| --- | --- |
| Tests du jeu | `npm run test:echo` |
| Typage | `npm run typecheck` |
| Lint | `npm run lint` |
| Format | `npm run format` |
| Garde-fous d'outillage | `npm run test:stack` |
| Build des scripts | `npm run build` |
| Jouer sans Blazor | `python3 -m http.server 5182 --directory wwwroot` puis `http://localhost:5182/echo/game.html` |
| Démarrer à un endroit | `…/echo/game.html?level=jardins&debug&x=345` (`marees`, `orage`) |
| Modèle Blender | `tools/blender/run.sh tools/blender/<script>.py` puis `npm run optimize:models` |

### 1.3 Définition de « terminé »

Une tâche est terminée quand **tout** ceci est vrai :

- `npm run typecheck`, `npm run lint`, `npm run test:echo` et `npm run test:stack` passent ;
- les tests demandés par la tâche existent et échouaient avant le changement ;
- les trois niveaux sont toujours finis sans mort par le robot (`tests/echo/echo-game-bots.ts`) ;
- pour une tâche visible : une capture à 1280×720 a été prise à l'adresse `?level=…&debug&x=…` indiquée et regardée ;
- le compte rendu dit ce qui a été vérifié par test, ce qui a été vu en capture, et ce qui n'a pas été vérifié.

### 1.4 Qui peut faire quoi

| Taille | Signification | Exécutant conseillé |
| --- | --- | --- |
| S | un fichier, moins de 80 lignes, recette complète ci-dessous | modèle simple |
| M | 2 à 4 fichiers, recette complète | modèle simple, relu |
| L | touche le cœur (collisions, boucle, sauvegarde) | modèle intermédiaire |
| XL | refonte transversale ou création artistique (Blender, niveau entier) | modèle fort, relu par un humain en jeu |

Les tâches d'art (modèles, décors, animations) et de composition de niveau sont XL : un modèle simple peut poser
les données, mais seul un essai manette en main dit si c'est bon. Ne pas les déclarer finies sans essai humain.

---

## 2. Carte du code

Racine : `src/MudBlazorWebAppJeremyEtu.Client/`.

| Sujet | Fichier | Ce qu'il contient |
| --- | --- | --- |
| Réglages | `Scripts/echo/game/simulation/Tuning.ts` | `FIXED_STEP`, `PLAYER` (taille 0,76 × 1,8 m, marche 6,8, course 10,6, saut 13, gravité 30), `MOVES` |
| Types | `simulation/Types.ts` | `Platform`, `Pickup`, `Hazard`, `Spring`, `Updraft`, `Gate`, `Switch`, `Level`, `PlayerState`, `SimState`, `Intent`, `SimEvent` |
| Pas de simulation | `Simulation.ts` | `createSimulation`, `stepSimulation` (ordre des étapes), `placePlayer`, `enterCourse` |
| Entrées → vitesses | `simulation/Control.ts` | élan, saut, plané, course murale, charge de frappe, plongeon |
| Collisions | `simulation/Movement.ts` | `moveAndCollide`, `collideX`, `scanVertical`, `landOn`, `jump` |
| Outils communs | `simulation/Core.ts` | `box(player)`, `overlap`, `emit`, `damage`, `respawn`, `reward`, `findFooting` |
| Monde | `simulation/World.ts` | pickups, contact ennemis, tirs, interrupteurs, portes, dangers, poursuite, jalons, arrivée |
| Accessoires | `simulation/Props.ts` | ressorts, planches friables |
| Combat | `simulation/Combat.ts` | `strike`, `defeat`, `shockwave`, cages |
| Ennemis | `Foes.ts` | table `FOES`, `makeFoe`, `thinkFoe`, `thinkBoss` |
| Niveaux | `levels/Gardens.ts`, `Tides.ts`, `Storm.ts` + `*Life.ts` | plateformes ; ennemis, pickups, textes |
| Briques de niveau | `levels/Builders.ts` | `ground`, `ledge`, `plank`, `track`, `guide`, `arc`, `enemy`, `snapToGround`, `platformTop` |
| Assemblage | `Levels.ts`, `levels/Hub.ts`, `levels/Medals.ts`, `Catalog.ts` | `courseLevel(id)`, galerie, médailles, fiche de chaque niveau |
| Progression | `Progress.ts` | étoiles, records, clé `journey-next:progress:v1` |
| Boucle, HUD, bilan | `game/loop.ts`, `hud.ts`, `results.ts`, `level.ts`, `context.ts` | pas fixe, interpolation, chargement, écran de fin |
| Entrées | `Scripts/echo/PreviewInput.ts`, `game/controls.ts`, `game/gamepad.ts` | `sample()` rend `x, y, run, jumpHeld, downHeld, attackHeld` |
| Caméra | `worldview/Frame.ts` (`followCamera`), `WorldView.ts` (l. 96 : `view.viewH`) | caméra orthographique, suivi, secousse |
| Héros | `SileActor.ts` | choix du clip : `Idle Walk Run Rise Fall Glide Land Punch PunchHeavy Charge Pound WallRun Hurt` |
| Terrain dessiné | `TerrainSkin.ts`, `worldview/Terrain.ts`, `wwwroot/img/echo/<thème>/terrain.json` | peau de collines (Jardins seulement), tuiles peintes |
| Effets | `FxEvents.ts` + `fxevents/`, `particles/` | une fonction par événement de simulation |
| Sons, musique | `Scripts/echo/instruments/`, `musicscores/`, `MusicPreview.ts` | synthèse Web Audio, partitions par thème |
| Modèles | `tools/blender/*.py` → `wwwroot/models/echo/*.glb` | `sile.py`, `foes.py`, `mechs.py`, `props.py`, `env_*.py`, `bd_*.py`, `tr_*.py` |
| Tests | `tests/echo/` | `echo-game-bots.ts` (robot), `echo-game-helpers.ts` (`run`, `arena`, `wall`, `foeAt`, `bossArena`, `reaches`) |

Faits utiles à connaître avant de commencer :

- Le sol est une liste de **rectangles**. `ground()` crée un bloc de 8 m de haut dont le dessus est à `y`.
  `platformTop(platform, time)` rend la hauteur du dessus (avec le mouvement vertical éventuel).
- Une marche de moins de 0,42 m est montée automatiquement (`collideX`). Il n'y a **aucune pente**.
- L'élan existe déjà : tenir une direction fait passer de la marche à la course en 0,4 s
  (`PLAYER.rampTime`). Maj n'est qu'un raccourci.
- Le joueur est unique : `state.player`. Tout le code le lit directement.
- L'arrivée est `player.x >= level.length` sans boss vivant. Les jalons s'activent par ordre de `x` croissant.
  La chute mortelle est `player.y < -9`. Ces trois règles supposent un niveau qui va de gauche à droite.
- La boucle passe déjà `downHeld` dans l'intention (`{ ...held, ...pending }` dans `game/loop.ts`), mais le type
  `Intent` ne le déclare pas.

---

## 3. Cible

### 3.1 Les sept piliers

1. **Élan** : on traverse un niveau sans s'arrêter si on joue bien. Les pentes, glissades, lianes et rebonds
   entretiennent la vitesse.
2. **Une idée par niveau** : chaque niveau a une mécanique que les autres n'ont pas, présentée, variée, puis
   poussée à fond.
3. **Lecture immédiate** : danger, route et récompense se lisent en moins d'une seconde.
4. **Mise en scène** : caméra qui recule sur un moment fort, poursuites spectaculaires, boss à phases.
5. **Générosité** : échec peu puni, jalons fréquents, beaucoup à collecter, secrets partout.
6. **Musique jouable** : chaque monde se conclut par une course rythmée.
7. **Envie de rejouer** : compteurs par niveau, coupes, variantes, déblocages.

### 3.2 Ce que le jeu doit contenir à la fin

- Trois niveaux refaits de 650 à 750 m, 4 à 6 minutes chacun, avec sections verticales et salles secrètes.
- Sept verbes nouveaux : pente, glissade, accroche de rebord, liane, nage, vent, plateformes commandées.
- Six ennemis nouveaux (deux par monde) et trois boss distincts à phases.
- Trois courses rythmées intégrées à la galerie comme finales à débloquer.
- Une variante par niveau (miroir chronométré), des coupes, dix prisonniers à libérer par niveau, des costumes.
- Caméra dirigée par zones, animations complètes du héros, terrain organique dans les trois thèmes.
- Option : coopération locale à deux joueurs (chantier N, le plus coûteux, à ne lancer qu'à la fin).

### 3.3 Hors périmètre

Éditeur de niveaux, jeu en ligne, classements serveur, voix. Rien de tout cela n'est nécessaire à la cible.

---

## 4. Ordre des chantiers et jalons

```text
A Fondations ──► B Mouvement ──► C Caméra ──► D Briques de niveau ──► E Jardins v6 (niveau étalon)
                                                                         │
                     F Ennemis et boss ◄─────────────────────────────────┤
                     G Marées v6, H Orage v6 (après validation de E)     │
                     I Poursuites v2 ─ J Finales rythmées ─ K Progression
                     L Présentation ─ M Audio ─ N Coopération (option) ─ O Qualité finale
```

| Jalon | Contenu | Porte de sortie |
| --- | --- | --- |
| J1 · Socle | A + B1 à B4 + C | Les trois niveaux actuels tournent avec pentes et caméra par zones ; robot sans mort |
| J2 · Niveau étalon | B5 à B7 + D + E + boss Jardins | Jardins v6 joué par un humain et jugé meilleur que la v5. **Rien d'autre ne démarre avant.** |
| J3 · Trois mondes | F + G + H | Trois niveaux, trois idées, trois boss |
| J4 · Spectacle | I + J + L + M | Poursuites, finales rythmées, animations, musique adaptative |
| J5 · Rejouabilité | K | Coupes, prisonniers, déblocages, variantes miroir |
| J6 · Finition | O (+ N si décidé) | Budgets tenus, téléphone et manette réels testés |

La règle du jalon J2 est la plus importante du plan : on valide la formule sur **un** niveau avant d'en refaire
trois. Refaire Marées et Orage avant d'avoir prouvé Jardins revient à tripler les erreurs.

---

## 5. Chantier A — Fondations

### A1 · Mettre les documents à jour (S)

- **But** : `docs/echo/legends-parity.md` et `gallery.md` décrivent des niveaux de 480, 365 et 340 m et un héros
  « sprite à 20 Hz ». Le code fait 620, 620 et 650 m avec des modèles Blender animés.
- **Fichiers** : `docs/echo/legends-parity.md`, `docs/echo/gallery.md`, `docs/echo/niveau-1.md`.
- **Étapes** : relire `levels/Gardens.ts`, `Tides.ts`, `Storm.ts` (commentaire d'en-tête de chaque fichier) et
  `levels/Medals.ts` ; corriger longueurs, sections, temps du robot, description de l'animation.
- **Fin** : aucun chiffre des documents ne contredit le code.

### A2 · Vérificateur de niveau (L)

- **But** : un test qui refuse un niveau injouable, pour que les exécutants de niveaux aient un filet.
- **Fichiers** : nouveau `Scripts/echo/game/levels/Lint.ts`, nouveau `tests/echo/echo-level-lint.test.ts`,
  `package.json` (ajout au script `test:echo`).
- **API** :

```ts
export interface LintIssue { rule: string; x: number; message: string }
export function lintLevel(level: Level): LintIssue[];
```

- **Règles à coder** (une fonction par règle) :
  1. `gap-too-wide` : entre deux sols consécutifs de la route principale, vide ≤ 6,5 m sans plané, ≤ 17 m avec
     un courant d'air ou un ressort dans les 6 m précédents.
  2. `step-too-high` : montée entre deux sols voisins ≤ 2,6 m, sauf paroi `runnable`, ressort ou liane proche.
  3. `checkpoint-spacing` : pas plus de 60 m entre deux jalons.
  4. `flat-run` : pas plus de 14 m de sol sans vide, danger, ennemi, pickup spécial ni changement de hauteur.
  5. `foe-floating` : tout ennemi au sol (`ronceur`, `carapace`, `tireur`, `cage`, boss) est posé sur un sol.
  6. `hazard-on-landing` : aucun danger dans les 1,5 m qui suivent un vide de plus de 4 m.
  7. `pickup-in-solid` : aucun pickup à l'intérieur d'un rectangle non traversable.
  8. `id-unique` : identifiants uniques par catégorie.
- **Tests** : un niveau fabriqué fautif par règle (utiliser `ground`, `track` de `Builders.ts`) ; puis
  `lintLevel(courseLevel(id))` vaut `[]` pour `jardins`, `marees`, `orage`. Si un niveau actuel viole une règle,
  noter l'endroit dans le compte rendu et ajuster le seuil de la règle, pas le niveau.
- **Fin** : 8 règles, 8 tests négatifs, 3 tests positifs.

### A3 · Affichage de mise au point (M)

- **But** : avec `?debug`, dessiner les rectangles de collision, la boîte du joueur, les boîtes des ennemis, les
  zones (courants, eau, caméra) et la position `x, y` du joueur.
- **Fichiers** : nouveau `Scripts/echo/game/worldview/Debug.ts`, appel depuis `WorldView.ts` si
  `query.has('debug')` (chercher l'usage existant de `debug` dans `game/boot.ts`).
- **Technique** : un `THREE.LineSegments` par catégorie, reconstruit à chaque `load`, mis à jour à chaque image
  pour les éléments mobiles. Aucun coût sans `?debug` (ne pas créer les objets).
- **Fin** : capture à `?level=jardins&debug&x=100` montrant les boîtes.

### A4 · Captures de référence (M)

- **But** : un script qui prend 8 captures par niveau à des `x` fixes, pour comparer avant et après.
- **Fichiers** : nouveau `tests/echo/echo-shots.browser.js` sur le modèle de `tests/echo/echo-game.browser.js`.
- **Sortie** : `artifacts/echo-shots/<niveau>-<x>.jpg` (dossier déjà présent à la racine du dépôt).
- **Fin** : 24 images produites ; le script n'est pas dans `test:echo` (il demande un navigateur).

### A5 · Robot paramétrable (M)

- **But** : le robot actuel marche. Il faut aussi un robot qui court, pour prouver qu'un niveau garde son élan.
- **Fichiers** : `tests/echo/echo-game-bots.ts`.
- **Étapes** : extraire les options `{ landing: boolean; pace: 'walk' | 'run' }` de `play()` ; exporter
  `runnerBot`. Ajouter dans `echo-game-course.test.ts` un test par niveau « le coureur finit ». Un échec ici est
  une information de conception : le noter, ne pas tordre le niveau à ce stade.
- **Fin** : `bot`, `landingBot`, `runnerBot` exportés ; tests existants inchangés.

---

## 6. Chantier B — Mouvement

Ordre imposé : B1, puis B2 à B7 dans n'importe quel ordre. Chaque tâche ajoute son test dans
`tests/echo/echo-game-movement.test.ts` (ou un nouveau fichier `echo-game-moves2.test.ts` s'il dépasse 500 lignes).

### B1 · Pentes (L) — la tâche la plus structurante du plan

- **But** : un sol peut monter ou descendre en continu. Le joueur le suit sans sauter, accélère en descente.
- **Fichiers** : `simulation/Types.ts`, `levels/Builders.ts`, `simulation/Movement.ts`, `simulation/Core.ts`,
  `simulation/Control.ts`, `simulation/Props.ts`, `Simulation.ts`, `Foes.ts`, `tests/echo/echo-game-bots.ts`.
- **Donnée** : dans `Platform`, ajouter `rise?: number`. Le dessus vaut `y + h` au bord gauche et
  `y + h + rise` au bord droit. `rise` négatif = descente vers la droite. Contrainte : `|rise| / w ≤ 0,6`.
- **Fonction centrale** dans `Builders.ts` :

```ts
// Hauteur du dessus à l'abscisse x. Remplace platformTop partout où l'on demande « où est le sol sous x ».
export function surfaceAt(platform: Platform, x: number, time = 0) {
    const t = Math.max(0, Math.min(1, (x - platform.x) / platform.w));
    return platformTop(platform, time) + (platform.rise ?? 0) * t;
}
export const slope = (id: string, x: number, width: number, from: number, to: number, extra: Partial<Platform> = {}) =>
    ground(id, x, width, from, { rise: to - from, ...extra });
```

- **Étapes** :
  1. Ajouter le champ, `surfaceAt`, `slope`. Dans `track()`, accepter une troisième forme d'étape
     `[largeur, hauteurGauche, hauteurDroite]` quand le troisième élément est un nombre.
  2. `Builders.topAt` : utiliser `surfaceAt(item, x)`.
  3. `Core.findFooting` : comparer `surfaceAt(item, player.x, state.time)` à `player.y` (tolérance 0,14 inchangée).
  4. `Movement.scanVertical` : `top` et `oldTop` deviennent `surfaceAt(platform, player.x, …)`.
  5. `Movement.collideX` : `top = surfaceAt(platform, clamp(player.x, platform.x, platform.x + platform.w), time)`.
     La règle « marche ≤ 0,42 m montée automatiquement » reste et suffit en montée.
  6. `Movement.moveAndCollide` : après le déplacement en `x`, si `player.grounded` et qu'un appui existe,
     faire `player.y = surfaceAt(appui, player.x, state.time)`. C'est ce qui colle le joueur au sol en descente.
     Sinon `grounded = false` (comportement actuel).
  7. `Props.isStanding`, `Simulation.placePlayer`, `surfaceUnder` du robot : même remplacement.
  8. `Control.updateGroundSpeed` : calculer `pente = (appui.rise ?? 0) / appui.w * Math.sign(player.vx)`
     (positif = on monte). Multiplier la vitesse cible par `1 - PLAYER.slopeDrag * pente` borné à
     `[0,85 ; 1,25]`. Ajouter `slopeDrag: 0.45` à `PLAYER`.
  9. `Foes.thinkFoe` : les ennemis au sol qui patrouillent doivent suivre la pente. Passer les plateformes dans
     `FoeState` (`state.level.platforms`) et, pour un ennemi non volant, poser
     `foe.y = snapToGround(platforms, foe.x, foe.baseY)` après le déplacement.
- **Règle de niveau** (à ajouter à A2, règle `slope-joint`) : les deux extrémités d'une pente touchent un sol
  voisin de même hauteur à 0,05 m près, ou un vide. Cela évite d'avoir à gérer le mur latéral d'une pente.
- **Tests** : (a) marcher sur une pente montante de 10 m × 4 m sans sauter arrive en haut, `grounded` à chaque
  pas ; (b) même chose en descente, jamais plus de 0,02 m d'écart avec `surfaceAt` ; (c) la vitesse en descente
  dépasse `PLAYER.run`, en montée reste en dessous ; (d) un Ronceur en patrouille sur une pente garde les pieds
  au sol ; (e) les trois niveaux existants donnent exactement le même temps de robot qu'avant (aucun `rise`).
- **Fin** : les 5 tests ; capture `?debug` d'une pente d'essai.

### B2 · Peau de terrain pour les pentes et les trois thèmes (L)

- **But** : la peau organique (`TerrainSkin.ts`) ne sert qu'aux Jardins (`worldview/Terrain.ts`, fonction
  `createSkin`, condition `level.theme !== 'jardins'`). Elle doit dessiner les pentes et exister pour Marées et Orage.
- **Fichiers** : `TerrainSkin.ts`, `worldview/Terrain.ts`, `tests/echo/terrain-skin.test.ts`.
- **Étapes** : (1) dans `runContour`, entre le bord gauche et le bord droit d'un bloc, interpoler la hauteur avec
  `rise` ; (2) sortir les couleurs (terre, herbe, liseré) dans une table par thème : Marées = pierre de quai
  moussue et algues, Orage = roche bleue givrée et cristaux ; (3) lever la condition de thème.
- **Fin** : tests de contour avec pente ; trois captures comparées à celles de A4. **Relecture humaine requise.**

### B3 · Glissade (M)

- **But** : en courant, Bas fait glisser le héros : boîte basse, passe sous les obstacles, bouscule les ennemis.
- **Fichiers** : `Types.ts`, `Tuning.ts`, `Core.ts`, `Control.ts`, `World.ts`, `Simulation.ts`.
- **Données** : `Intent.downHeld?: boolean` ; `PlayerState.sliding: number` (temps restant) et
  `PlayerState.height: number` (1,8 debout, 0,9 en glissade) ;
  `MOVES.slide = { minSpeed: 6, time: 0.7, boost: 1.15, friction: 5, height: 0.9, points: 150 }`.
- **Étapes** :
  1. `Core.box()` lit `player.height ?? PLAYER.height`. C'est le seul endroit à changer pour la boîte.
  2. Nouvelle étape `updateSlide(state, intent, dt)` dans `Control.ts`, appelée dans `stepSimulation` après
     `updateGroundSpeed`. Départ : au sol, `downHeld`, `|vx| ≥ minSpeed`, pas déjà en glissade →
     `sliding = time`, `vx *= boost`, événement `slide`. Pendant : `vx` décroît de `friction` par seconde ; sur une
     pente descendante le temps ne décroît pas (on glisse tant que ça descend). Fin : temps écoulé ou `downHeld`
     relâché, **seulement si** la place pour se relever existe (aucun rectangle entre `y + 0,9` et `y + 1,8`),
     sinon la glissade continue à 4 m/s minimum.
  3. `World.touchFoe` : si `sliding > 0` et ennemi non blindé, non boss, non cage → `strike` avec
     `source: 'slide'`. Blindé : étourdi (`exposed = 1,6`) et le joueur rebondit en arrière sans dégât.
  4. Le saut reste possible en glissade (saut long : `vx` conservé).
- **Tests** : passe sous un plafond à 1,2 m ; ne se relève pas sous le plafond ; renverse un Ronceur ; étourdit
  une Carapace ; ne démarre pas à l'arrêt.
- **Présentation** (dépend de L1) : clip `Slide`, poussière continue, son de frottement.

### B4 · Accroche de rebord (M)

- **But** : un saut un peu court se rattrape au bord. C'est le plus gros gain de confort du genre.
- **Fichiers** : `Types.ts`, `Tuning.ts`, `Movement.ts`, `Control.ts`.
- **Données** : `PlayerState.hang: { x: number; y: number; dir: number } | null` ;
  `MOVES.ledge = { reachMin: 1.15, reachMax: 1.95, climb: 9.5, regrab: 0.3 }`.
- **Règle d'accroche** (dans `collideX`, quand un mur est touché) : joueur en l'air, `vy ≤ 0`, pas en plongeon,
  plateforme de type `ground` non `runnable`, et dessus du mur compris entre `player.y + reachMin` et
  `player.y + reachMax`. Alors `hang = { x, y: dessus - 1,8 + 0,1, dir }`, vitesses à zéro.
- **Pendant** : gravité coupée. Saut → `vy = climb`, `vx = dir × 3`, `hang = null`. Bas ou direction opposée →
  lâcher, et pas de nouvelle accroche pendant `regrab` secondes.
- **Tests** : saut trop court de 0,5 m rattrapé puis monté ; lâcher avec Bas ; pas d'accroche sur une paroi
  `runnable` (la course murale garde la priorité) ; pas d'accroche en plongeon.

### B5 · Lianes (L)

- **But** : s'accrocher, se balancer, se lancer. Entretient l'élan au-dessus des vides.
- **Fichiers** : `Types.ts`, `Tuning.ts`, nouveau `simulation/Swing.ts`, `Simulation.ts`, `Control.ts`.
- **Données** :

```ts
export interface Rope { id: string; x: number; y: number; length: number } // (x, y) = point d'attache en haut
// Level.ropes?: Rope[]
// PlayerState.swing: { id: string; angle: number; speed: number } | null   angle en radians, 0 = à la verticale
// MOVES.rope = { grab: 0.9, pump: 2.4, damping: 0.35, launch: 1.12, regrab: 0.45, maxAngle: 1.25 }
```

- **Physique** (pendule) : à chaque pas,
  `speed += (-(PLAYER.gravity / length) * sin(angle) + axis * pump - damping * speed) * dt`, `angle += speed * dt`,
  borné à `±maxAngle`. Position du joueur : `x = rope.x + length × sin(angle)`,
  `y = rope.y - length × cos(angle) - 0,9`.
- **Accroche** : en l'air, à moins de `grab` mètres du bas de la liane, hors délai `regrab`. Vitesse angulaire
  initiale : `(vx × cos(angle) + vy × sin(angle)) / length`.
- **Lâcher** : sur saut. `vx = length × speed × cos(angle) × launch`,
  `vy = length × speed × sin(angle) × launch + 5`. `jumpArmed = true` pour autoriser le plané.
- **Ordre dans `stepSimulation`** : si `player.swing`, exécuter `updateSwing` et sauter `updateGroundSpeed`,
  `updateVerticalMotion` et `moveAndCollide` ; garder `updateProps` et `updateWorld` (on peut frapper et
  ramasser en se balançant).
- **Tests** : accroche en plein saut ; l'amplitude grandit en pompant dans le sens du mouvement ; un lâcher en
  bout de course franchit 9 m ; deux lianes enchaînées franchissent 20 m ; un dégât fait lâcher.
- **Présentation** : modèle de liane dans `tools/blender/mechs.py`, clip `Swing` (L1).

### B6 · Eau et nage (L)

- **Données** :

```ts
export interface Water { id: string; x: number; y: number; w: number; h: number; flow?: { x: number; y: number } }
// Level.waters?: Water[]
// Level.tide?: { period: number; low: number; high: number }   marée globale : la surface de TOUTES les eaux
//                                                              oscille entre low et high (mètres ajoutés à h)
// PlayerState.swimming: boolean
// MOVES.swim = { gravity: 6, sink: 3, stroke: 6.5, speed: 5.5, accel: 30, leap: 12 }
```

- **Fichiers** : `Types.ts`, `Tuning.ts`, nouveau `simulation/Water.ts`, `Control.ts`, `Simulation.ts`.
- **Règles** : `swimming` vrai si le centre de la boîte est dans une eau. En nage : gravité `swim.gravity`,
  chute plafonnée à `-sink`, chaque appui sur saut donne `vy = stroke` (répétable), vitesse horizontale
  plafonnée à `speed`, le courant `flow` s'ajoute à la vitesse, pas de plané ni de plongeon ni de course murale.
  Un saut pressé à moins de 0,4 m de la surface donne `vy = leap` (sortie de l'eau). La frappe fonctionne.
  Pas de jauge d'air : le jeu reste généreux.
- **Marée** : `waterTop(water, state) = water.y + water.h + lerp(low, high, 0,5 - 0,5 × cos(2π × time / period))`.
- **Conséquence** : la chute mortelle `y < -9` ne s'applique pas dans une eau.
- **Tests** : couler lentement ; remonter par appuis ; le courant emporte ; sortie par bond ; avec marée, une
  corniche inaccessible à marée basse est atteinte à la nage à marée haute.

### B7 · Vent et plateformes commandées (M)

- **Vent** : dans `Updraft`, ajouter `push?: number` (accélération horizontale en m/s², appliquée en l'air et
  divisée par 3 au sol) et `gust?: { on: number; off: number; phase?: number }` (rafales, même logique que
  `Hazard.jet` dans `World.isHazardLive`). Fichier : `Control.ts` (`updateVerticalMotion`, `updateGroundSpeed`).
- **Plateformes commandées** : dans `Platform`, ajouter
  - `when?: string` : n'existe que si l'interrupteur de cet identifiant est allumé ;
  - `blink?: { on: number; off: number; phase?: number }` : solide seulement pendant `on` ;
  - `orbit?: { cx: number; cy: number; r: number; period: number; phase?: number }` : tourne autour d'un centre
    (roues à aubes).
- **Technique** : une seule fonction `isSolid(platform, state)` dans `Core.ts`, appelée partout où le code teste
  `platform.broken` aujourd'hui (`collideX`, `scanVertical`, `findFooting`, `Props.ts`, le robot). Pour `orbit`,
  ajouter `platformX(platform, time)` et déplacer le joueur posé dessus du même écart en `x` à chaque pas
  (sinon il glisse de la plateforme).
- **Tests** : rafale qui raccourcit puis allonge un saut ; plateforme `when` traversée éteinte et solide allumée ;
  plateforme `blink` qui lâche le joueur ; joueur immobile transporté par une plateforme `orbit` pendant un tour.

### B8 · Frappes en mouvement (M)

- **But** : frapper ne doit jamais casser l'élan.
- **Règles** : (1) frappe en l'air = coup tournoyant qui touche des deux côtés (boîte centrée, largeur 2,4 m) et
  réduit la chute de 30 % pendant le coup ; (2) frappe en course (`|vx| > 8`) : portée +0,5 m et `vx` conservé ;
  (3) frapper une graine de Tireur la **renvoie** : elle repart en sens inverse, devient un tir du joueur et
  blesse le premier ennemi touché (y compris un boss étourdi ou non, 1 point).
- **Fichiers** : `Tuning.ts` (`MOVES.air`, `MOVES.runStrike`), `World.ts` (`fistAt`, `updateShots` : ajouter
  `Shot.friendly?: boolean`), `Combat.ts`.
- **Tests** : un coup aérien touche un ennemi derrière ; la graine renvoyée abat son Tireur ; la frappe en course
  ne change pas `vx`.

---

## 7. Chantier C — Caméra dirigée

### C1 · Zones de caméra (L)

- **Donnée** :

```ts
export interface CameraZone {
    from: number; to: number;      // intervalle en x
    zoom?: number;                 // 1 = cadrage normal, 1.35 = on voit 35 % plus large
    lift?: number;                 // décalage vertical en mètres
    lead?: number;                 // avance horizontale, en fraction de la largeur (0.19 par défaut)
    lockY?: number;                // fige la hauteur (arènes de boss)
    blend?: number;                // durée du fondu, 0.8 s par défaut
}
// Level.cameras?: CameraZone[]
```

- **Fichiers** : `simulation/Types.ts`, `worldview/Frame.ts`, `WorldView.ts`, `worldview/Types.ts`.
- **Étapes** : (1) ajouter `view.zoom` (courant) ; (2) dans `followCamera`, trouver la zone sous le joueur,
  faire tendre `view.zoom` vers `zone.zoom ?? 1` avec `1 - exp(-dt / blend)` ; (3) là où `WorldView.ts` calcule
  `view.viewH` (ligne 96) et règle les bords de la caméra orthographique, multiplier la largeur et la hauteur
  par `view.zoom` et appeler `camera.updateProjectionMatrix()` quand le zoom change de plus de 0,001 ;
  (4) vérifier que les fonds (`animateBackdrops`) se redimensionnent bien avec `viewW` et `viewH`.
- **Tests** : sortir le calcul dans une fonction pure `cameraTarget(view, level, player)` et la tester (zoom,
  verrou, fondu). Mouvement réduit (`view.reduced`) : pas de fondu, valeur directe.

### C2 · Cadrages automatiques (M)

- Boss : dès `state.boss`, cadrer le milieu entre le joueur et le boss, zoom 1,25.
- Poursuite : dès `state.chase`, zoom 1,2 et avance réduite à 0,1 pour voir le danger derrière.
- Plané et chute longue : descendre la caméra de 2 m quand `vy < -8` pendant plus de 0,3 s.
- Regard vers le haut ou le bas : Haut ou Bas tenu 0,6 s à l'arrêt décale de ±3 m.
- **Fichier** : `worldview/Frame.ts`. Chaque règle est une petite fonction qui corrige la cible.

### C3 · Taille du héros à l'écran (S)

- Aujourd'hui le héros mesure environ 14 % de la hauteur d'écran. Essayer un `span` plus petit de 10 % dans
  `WorldView.ts` et comparer les captures A4. Garder la valeur qui lit le mieux le héros sans cacher la route
  2 secondes devant (à 10,6 m/s : 21 m visibles devant le joueur). **Décision humaine.**

---

## 8. Chantier D — Briques de niveau

### D1 · Jalons, arrivée et chute par zone (L)

- **But** : permettre les sections verticales et les retours en arrière.
- **Données** : `Checkpoint.zone?: { w: number; h: number }` et ordre = position dans le tableau ;
  `Level.finish?: { x: number; y: number; w: number; h: number }` ; `Level.pits?: { from: number; to: number; y: number }[]`.
- **Règles** : un jalon s'active quand son indice dépasse l'indice courant et que le joueur est au sol dans sa
  zone (par défaut 3 × 3 m autour du point). `SimState.checkpointIndex: number` remplace la comparaison en `x`
  dans `World.updateCheckpoints`. L'arrivée est le recouvrement avec `finish` s'il existe, sinon la règle
  actuelle. La chute mortelle est `y < fosse.y` de la zone, sinon `-9`.
- **Tests** : tour en zigzag où le jalon suivant est à un `x` plus petit ; les trois niveaux actuels inchangés.

### D2 · Salles secrètes (L)

- **Donnée** : `Level.doors?: { id: string; x: number; y: number; w: number; h: number; to: string }[]` (paires)
  et `Level.rooms?: { id: string; from: number; to: number; floor: number }[]`.
- **Principe** : une salle est construite avec les mêmes briques, à des `x` au-delà de `level.length + 100`.
  Entrer dans une porte (Haut pressé devant elle) téléporte à la porte jumelle après un fondu de 0,25 s.
  `SimState.room: string | null`. Dans une salle : pas d'arrivée, la caméra est bornée à `[from, to]`, la limite
  `player.x ≤ level.length + 2` de `moveAndCollide` est remplacée par les bornes de la salle.
- **Contenu type** : une salle = un défi de 15 à 25 secondes, un prisonnier ou un souvenir au bout, une sortie.
- **Tests** : aller-retour ; l'arrivée ne se déclenche pas dans une salle ; mourir dans une salle renvoie à sa porte.

### D3 · Poursuite verticale et défilement imposé (M)

- Dans `ChaseZone`, ajouter `axis?: 'x' | 'y'` et `path?: [number, number][]` (points de passage du danger).
  Avec `axis: 'y'`, le danger monte : le joueur perd si `player.y < chase.y`.
- Fichier : `World.updateChase`. Garder le comportement actuel quand les champs sont absents.

### D4 · Miroir de niveau (M)

- `export function mirrorLevel(level: Level): Level` dans un nouveau `levels/Mirror.ts` : chaque `x` devient
  `length - x - w`, `rise` change de signe, les angles de ressort et les `push` de vent s'inversent, les tableaux
  ordonnés en `x` sont retriés, l'ordre des jalons est inversé.
- **Test** : le robot (qui court vers la droite) finit `mirrorLevel(mirrorLevel(niveau))` dans le même temps
  que `niveau` ; `lintLevel(mirrorLevel(niveau))` vaut `[]`.

### D5 · Traînées d'éclats par trajectoire (M)

- **But** : remplacer les lignes droites au sol par des tracés qui montrent le meilleur chemin.
- Nouveau builder `flightPath(pickups, prefix, { x, y, vx, vy, glide?, step })` : simule un saut avec les
  constantes de `Tuning.ts` et pose un éclat tous les `step` mètres le long de la trajectoire réelle.
- Règle de composition : au sol plat, **pas** d'éclats alignés sur plus de 6 m ; on les réserve aux arcs de saut,
  aux pentes (ils suivent la pente à 1 m), aux lianes (arc du balancier) et aux routes facultatives.

---

## 9. Chantier E — Jardins v6, le niveau étalon (XL)

Idée unique : **la pente et la liane**. C'est le niveau de l'élan végétal.

| # | Section | x (m) | Contenu | Brique nouvelle |
| --- | --- | --- | --- | --- |
| 1 | L'orée | 0–70 | Collines en vraies pentes, premier vide, un Ronceur à écraser. Zéro texte bloquant. | B1 |
| 2 | Les toboggans | 70–150 | Trois descentes où l'on glisse sous des racines basses ; Ronceurs à renverser en glissant. | B3 |
| 3 | Le premier balancier | 150–215 | Une liane au-dessus d'un vide sans danger, puis deux, puis trois avec un Semeur dessous. | B5 |
| 4 | Le tronc creux | 215–270, monte de 38 m | Section verticale dans un arbre : rebords, accroches, paroi marquée, ressorts. Tomber ne tue pas. | B4, D1 |
| 5 | La canopée | 270–360 | Route haute de lianes et rebords qui oscillent ; route basse au sol avec Bourdons. Les deux se rejoignent. | B5 |
| 6 | La lanterne | 360–410 | Interrupteur qui ouvre la porte et fait pousser un pont (`when`), porte de salle secrète. | B7, D2 |
| 7 | La fuite | 410–540 | Les ronces poursuivent sur une longue descente : glissades, lianes, planches qui cèdent. Zoom 1,2. | D3, C2 |
| 8 | Le grand plané | 540–590 | Du sommet à l'arène, courants d'air. Conservé de la v5. | — |
| 9 | L'arène | 590–700 | Gardien-racine en trois phases (F4). | F4 |

Contenu obligatoire : 10 cages (dont 3 en salles secrètes et 2 sur routes hautes), 3 souvenirs, 4 lettres,
2 salles secrètes, 14 jalons au moins, 300 éclats environ.

Méthode de construction (à suivre dans cet ordre, une étape par commit) :

1. Version grise : plateformes seules, robot marcheur et robot coureur finissent, `lintLevel` vide.
2. Dangers et ennemis, section par section. Chaque idée apparaît trois fois : seule et sans risque, puis avec
   un danger, puis combinée avec une idée précédente.
3. Éclats (D5), cages, souvenirs, lettres.
4. Zones de caméra (C1), textes de section (`gardenEvents`).
5. Essai humain. Noter chaque mort jugée injuste et chaque passage ennuyeux avec son `x`. Corriger. Recommencer.
6. Recaler `levels/Medals.ts` : or = temps du robot coureur × 1,25.

Règles de rythme : après chaque section tendue, 8 à 12 m calmes avec une récompense ; aucune nouveauté dans les
3 m qui suivent un jalon ; un jalon avant chaque épreuve longue.

Tests à mettre à jour dans `tests/echo/echo-game-course.test.ts` : longueur, nombre de cages, de souvenirs, de
jalons ; le marcheur finit sans mort ; le coureur finit ; les routes hautes sont atteintes.

**Porte de sortie J2** : une personne qui n'a pas travaillé sur le niveau le joue trois fois et répond oui à
« as-tu envie de le refaire pour mieux faire ? ».

---

## 10. Chantier F — Ennemis et boss

### F1 · Tirs à trajectoire courbe (S)

- `Shot.gravity?: number`. Dans `World.updateShots` : `shot.vy -= (shot.gravity ?? 0) * dt`. Test : un tir lancé à
  45° retombe à la portée attendue.

### F2 · Six ennemis (M chacun pour le comportement, XL pour le modèle)

Chaque ennemi : une entrée dans `FOES`, une fonction `thinkXxx` dans `Foes.ts` (ou un fichier
`foes/Xxx.ts` si `Foes.ts` dépasse 500 lignes), un test de télégraphe, un test de défaite, un modèle dans
`tools/blender/foes.py`, un branchement dans `worldview/Creatures.ts` et `AnimateFoes.ts`.
**Tout ennemi prévient au moins 0,5 s avant de blesser.**

| Monde | Nom | Comportement | Comment le battre |
| --- | --- | --- | --- |
| Jardins | Semeur | Enterré, invisible sauf deux feuilles. Jaillit quand le joueur est à 3 m (0,6 s de frémissement), reste 1,5 s, se renterre. | Frappe ou saut dessus quand il est sorti |
| Jardins | Bourdon | Vole en ligne, s'arrête, pique en diagonale vers le joueur (0,6 s de vrombissement), remonte. | Saut dessus pendant la remontée, ou frappe |
| Marées | Pinceur | Marche de côté, carapace en haut : sauter dessus rebondit sans le blesser. Pince devant lui. | Frappe dans le dos, glissade, onde de choc |
| Marées | Sauteur | Bondit hors de l'eau en arc, toutes les deux mesures (calé sur 112 BPM). | Frappe en l'air ; ou sert de marchepied |
| Orage | Nuée | Nuage qui dérive au-dessus de la route ; foudroie à la verticale un temps sur quatre (128 BPM), précédé d'une lueur au sol. | Saut dessus, depuis une route haute |
| Orage | Givreur | Lance des blocs de glace en cloche (F1). Le bloc posé devient une plateforme glissante 4 s. | Frappe ; ses blocs servent à monter |

### F3 · Boss décrits par des données (L)

- **But** : aujourd'hui `thinkBoss` est écrit pour le seul Gardien. Le rendre pilotable par un script.

```ts
type BossStep =
    | { do: 'walk'; t: number; speed: number }
    | { do: 'warn'; t: number }                                   // télégraphe obligatoire avant toute attaque
    | { do: 'waves'; speed: number }                              // ondes au sol, à sauter
    | { do: 'volley'; count: number; gap: number; arc?: boolean } // tirs renvoyables (B8)
    | { do: 'summon'; kind: string; count: number }
    | { do: 'move'; to: number; t: number }                       // change de place dans l'arène
    | { do: 'stun'; t: number };                                  // seule fenêtre de dégâts
export interface BossScript { hp: number; phases: { above: number; loop: BossStep[] }[] }
// FoeSpec.script?: string  → clé dans une table BOSS_SCRIPTS
```

- **Étapes** : écrire l'interpréteur (`foe.step`, `foe.t`), réécrire le Gardien actuel comme premier script et
  vérifier que tous les tests de `echo-game-wall-boss.test.ts` passent **sans les modifier**.

### F4 · Trois boss

| Monde | Boss | Phase 1 | Phase 2 | Phase 3 |
| --- | --- | --- | --- | --- |
| Jardins | Gardien-racine (existant, enrichi) | Ondes à sauter, puis étourdi | Fait pousser deux plateformes de racines et invoque deux Semeurs | L'arène se couvre d'épines par moitiés alternées ; il faut le frapper depuis les racines |
| Marées | La Vanne-mère (machine de marée) | Jets au tempo ; trois pistons à frapper pour l'étourdir | L'eau monte dans l'arène (marée B6) : combat à la nage, courants | Elle tire des graines en cloche : les renvoyer (B8) |
| Orage | Le Cœur de l'orage (œil dans un nuage) | Foudre en motifs sur le temps ; paratonnerres à allumer pour le faire descendre | Vent en rafales qui pousse vers le vide | Ascension : il fuit vers le haut, on le suit sur des plateformes `blink`, et on l'achève au sommet |

Chaque boss : 5 à 9 points de vie, un jalon juste avant, vie rendue à la réapparition, barre de vie (elle existe
déjà dans le HUD), un test « le robot de boss gagne » et un test « rester immobile fait perdre ».

---

## 11. Chantiers G et H — Marées v6 et Orage v6 (XL chacun)

À ne commencer qu'après la porte de sortie J2. Même méthode en six étapes que Jardins.

### G · Marées v6 — idée unique : **l'eau qui monte et descend**

| # | Section | x (m) | Contenu |
| --- | --- | --- | --- |
| 1 | Le port | 0–80 | Quais en pente, premiers Pinceurs. La marée est visible mais sans conséquence. |
| 2 | Les bassins | 80–170 | Première nage sans danger, puis courants, puis Sauteurs. |
| 3 | Les roues | 170–260 | Roues à aubes (`orbit`) comme ascenseurs, jets au tempo. |
| 4 | La citerne | 260–330, descend de 30 m puis remonte | Section verticale : on descend à marée basse, on remonte porté par la marée haute. Salle secrète sous l'eau. |
| 5 | Les tuyaux | 330–420 | Canons de cuivre en chaîne ; glissade dans les conduites basses. |
| 6 | Le récif | 420–510 | Corniches accessibles seulement à marée haute ; il faut attendre ou trouver l'autre route. |
| 7 | La crue | 510–640 | Poursuite **verticale** (D3) : l'eau monte dans un puits de 45 m. |
| 8 | La Vanne-mère | 640–720 | Boss. |

Refaire la partition de marée pour qu'elle dure un nombre entier de mesures à 112 BPM (`tide.period = 16 × 60 / 112`).

### H · Orage v6 — idée unique : **le vent et la foudre**

| # | Section | x (m) | Contenu |
| --- | --- | --- | --- |
| 1 | La constellation | 0–80 | Pentes de roche, vent léger de dos qui allonge les sauts. |
| 2 | Les rafales | 80–170 | Rafales alternées : sauter pendant la bonne. Nuées. |
| 3 | Les paratonnerres | 170–260 | Frapper un paratonnerre allume un pont d'éclairs (`when`) pour 6 s. |
| 4 | Le verglas | 260–340 | Glace en pente : glissades longues, Givreurs dont les blocs servent de marches. |
| 5 | La nuit | 340–430 | Plateformes `blink` visibles seulement dans les éclairs (un temps sur quatre). Salle secrète. |
| 6 | Le gouffre | 430–500 | Grand plané contre le vent, puis avec. |
| 7 | La tour | 500–570, monte de 50 m | Ascension verticale : parois, accroches, vent latéral. |
| 8 | La tempête | 570–670 | Poursuite du mur d'orage sur glace. |
| 9 | Le Cœur de l'orage | 670–760 | Boss, dont la phase 3 monte. |

Pour la section « La nuit » : ajouter dans `postfx/Themes.ts` un paramètre d'obscurité piloté par le temps de
musique, avec un éclair blanc bref. **Respecter le réglage « mouvement réduit »** : pas de flash, plateformes
toujours faiblement visibles.

---

## 12. Chantier I — Poursuites v2 (L)

Aujourd'hui une poursuite est un mur vertical qui avance (`World.updateChase`), avec un bord rouge net à l'écran.

1. **Un poursuivant modélisé** par monde : la Ronce-mère (Jardins), la Vague (Marées), le Mur d'orage (Orage).
   Modèle dans `tools/blender/`, animé, placé à `state.chase.x`. Supprimer le bord rouge dur de `worldview/Hazards.ts`.
2. **Le décor cède** : derrière le poursuivant, les plateformes passent `broken` et des débris tombent
   (événement `chase-break`, particules dans `fxevents/Level.ts`).
3. **Vitesse élastique** : si le joueur a plus de 14 m d'avance, le poursuivant accélère de 15 % ; à moins de
   4 m, il ralentit de 10 %. La tension reste constante sans devenir injuste. Champs `ChaseZone.rubber`.
4. **Musique** : pendant `state.chase`, passer l'humeur musicale à `chase` (tempo identique, batterie doublée,
   voir M2).
5. **Jalon au milieu** de toute poursuite de plus de 60 m.
6. **Test** : le robot coureur passe ; le robot marcheur est rattrapé (preuve que la poursuite exige de courir).

---

## 13. Chantier J — Finales rythmées (L)

Les trois courses (`cadence-aube`, `cadence-cuivre`, `cadence-verre`) existent dans `Score.ts` et `musicscores/`
mais ne sont accessibles que par `?level=`.

1. Ajouter un quatrième tableau dans `levels/Hub.ts`, « Les cadences », qui ouvre un petit hall à trois cadres.
2. Chaque cadence se débloque en finissant le niveau du même monde (K3).
3. Enrichir les partitions avec les nouveaux verbes compatibles avec le défilement imposé : glissade, liane,
   ressort. Ajouter les jetons correspondants dans `Score.ts` et étendre la validation d'équité existante
   (`musicscores/validate.ts`).
4. Allonger chaque course à 2 minutes avec un pont plus calme au milieu.
5. Garder la règle actuelle : aucun appui hors tempo n'est refusé.

---

## 14. Chantier K — Progression et rejouabilité

### K1 · Sauvegarde v2 (M)

- Fichier : `Progress.ts`. Nouvelle clé `echo:progress:v2`. À la lecture, si la v2 est absente, lire
  `journey-next:progress:v1` et la convertir ; ne jamais supprimer la v1.
- Nouveau contenu par niveau : `rescued: string[]` (identifiants de cages), `shardBest: number`,
  `cup: 0 | 1 | 2 | 3`, `mirror: { time: number; medal: string | null }`. Global : `skins: string[]`, `skin: string`.
- Tests : migration, stockage corrompu, stockage refusé (les cas existent déjà pour la v1, les reprendre).

### K2 · Prisonniers et coupes (M)

- Chaque cage ouverte ajoute son identifiant à `state.rescued`. Le HUD affiche `n / 10`. Le bilan montre dix
  emplacements. Une cage déjà libérée dans une partie précédente apparaît ouverte et vide.
- Coupe d'éclats : bronze à 50 % des éclats du niveau, argent à 75 %, or à 95 %. Calcul dans `Progress.ts`.
- Les trois étoiles deviennent : arrivée, dix prisonniers, coupe d'or. Le « sans retour au jalon » devient un
  badge séparé (il punit trop pour être une étoile).

### K3 · Déblocages (M)

| À débloquer | Condition |
| --- | --- |
| Marées | finir Jardins |
| Orage | finir Marées et 8 prisonniers au total |
| Cadence d'un monde | finir le niveau du monde |
| Variante miroir d'un niveau | 6 prisonniers dans ce niveau |
| Costume 1, 2, 3 de Sile | 10, 20, 30 prisonniers |

Dans la galerie, un tableau verrouillé est drapé, avec sa condition écrite sur la plaque. Ajouter le paramètre
`?unlock` (avec `debug`) pour les tests.

### K4 · Variante miroir chronométrée (M)

- Utilise D4. Chronomètre visible, pas de jalons de vie (trois cœurs pour tout le parcours), médailles propres,
  fantôme du meilleur temps (enregistrer `x, y` toutes les 0,1 s ; afficher une silhouette translucide).

### K5 · Le coût de l'échec (S)

- La mort coûte 150 points, ce que personne ne remarque. Remplacer par : le multiplicateur de combo et le badge
  « sans retour » sont perdus, les éclats ramassés depuis le dernier jalon reviennent en place. Rester généreux :
  pas de compteur de vies.

### K6 · Costumes (M)

- Un costume = une table de teintes appliquée aux matériaux de `sile.glb` dans `SileActor.ts`
  (`instantiate(..., { lift, thickness, rim })` reçoit une option `tint`). Trois costumes, choix dans les options.

---

## 15. Chantier L — Présentation

### L1 · Clips d'animation du héros (XL)

- Fichier : `tools/blender/sile.py`, puis `SileActor.ts` (`chooseClip`).
- Clips à ajouter : `Slide`, `LedgeHang`, `LedgeClimb`, `Swing`, `Swim`, `SwimIdle`, `AirSpin`, `Victory`,
  `Defeat`, `LookUp`, `Skid` (demi-tour à pleine vitesse), `IdleFidget` (après 6 s d'inaction).
- Priorité dans `chooseClip` : blessure, défaite, plongeon, accroche, liane, nage, glissade, course murale,
  frappe, charge, air, réception, déplacement.
- Test : une fonction pure `clipFor(playerState)` et un test par état.

### L2 · Réactions (M)

- Fin de niveau : Sile danse (`Victory`), la caméra zoome à 0,8, les éclats comptés défilent un par un dans le
  bilan avec un son qui monte.
- Mort : `Defeat` de 0,5 s, fondu en iris centré sur le héros, réapparition. Durée totale ≤ 1,2 s.
- Ennemis : sursaut quand le joueur approche à grande vitesse, regard qui suit, envol exagéré à la défaite.
- Éclats : ils battent sur le temps de la musique (échelle +8 % sur le temps fort).

### L3 · Défauts visibles à corriger (M)

1. Jardins : une bande horizontale nette coupe la canopée en haut de l'écran (visible à `?level=jardins&debug&x=100`).
   Chercher le plan d'avant-scène (`bd_fg`) dans `Backdrop2D.ts` et `tools/blender/bd_jardins.py` ; adoucir son
   bord bas par un dégradé alpha.
2. Les aides clavier restent affichées en bas pendant toute la partie : les faire disparaître après 8 s ou après
   la première utilisation de chaque touche (`game/hud.ts`, fonction `showHints`).
3. Arêtes rectangulaires des blocs : résolu par B2.

### L4 · Décors propres aux nouvelles sections (XL)

- Intérieur du tronc (Jardins), citerne et conduites (Marées), tour et nuit d'éclairs (Orage) : un jeu de fonds
  par section dans `tools/blender/bd_*.py`, avec fondu entre deux jeux de fonds piloté par une zone
  (`Level.backdrops?: { from: number; to: number; set: string }[]`).

---

## 16. Chantier M — Audio

- **M1 · Sons des nouveaux verbes** (M) : glissade, accroche, liane (grincement lié à la vitesse angulaire),
  entrée et sortie d'eau, brasse, rafale, plateforme `blink`. Fichier `instruments/sfx.ts`. Sous l'eau : filtre
  passe-bas à 900 Hz sur le bus de musique.
- **M2 · Musique en couches** (L) : quatre humeurs par thème, `calme`, `niveau`, `poursuite`, `boss`, qui
  ajoutent ou retirent des pistes sans redémarrer la phrase. Changement sur le premier temps de la mesure
  suivante. Fichiers `musicpreview/`, `musicscores/data-*.ts`.
- **M3 · Récompenses sonores** (S) : les éclats ramassés à la suite montent la gamme pentatonique du thème ;
  la série retombe après 1 s sans éclat.
- Limite à dire clairement : la musique est synthétisée. Le résultat dépend d'une écoute humaine au casque et
  sur téléphone, qu'aucun test ne remplace.

---

## 17. Chantier N — Coopération locale à deux (XL, option)

À ne lancer qu'après J5 et sur décision explicite. C'est la tâche la plus chère : `state.player` est lu partout.

1. `SimState.players: PlayerState[]`, et `state.player` devient un accesseur vers `players[0]` le temps de la
   migration. Migrer fichier par fichier : `Control.ts`, `Movement.ts`, `World.ts`, `Props.ts`, `Combat.ts`.
2. `stepSimulation(state, intents: Intent[])`.
3. Caméra : cadre la boîte englobante des joueurs, zoom jusqu'à 1,5 ; au-delà, le joueur en retard revient en
   bulle près de l'autre.
4. Un joueur tombé revient en bulle, que l'autre crève en la touchant. Défaite seulement si tous sont en bulle.
5. Entrées : clavier pour le joueur 1, manette pour le joueur 2 (`game/gamepad.ts`).
6. Second personnage : un modèle distinct (nouveau script Blender), mêmes clips.

---

## 18. Chantier O — Qualité finale

| Sujet | Cible | Comment vérifier |
| --- | --- | --- |
| Fluidité | 60 images/s sur un ordinateur portable à carte intégrée ; 30 stables sur un téléphone milieu de gamme | mesure réelle, affichage `?debug` |
| Appels de dessin | ≤ 300 par image | compteur du rendu |
| Chargement d'un niveau | ≤ 4 s sur connexion rapide | onglet Réseau |
| Latence d'entrée | pas de pas de simulation perdu entre l'appui et le saut | test de `game/loop.ts` |
| Manette réelle | les verbes nouveaux sont tous joignables | essai humain |
| Téléphone réel | portrait et paysage, bouton Bas ajouté pour glissade et plongeon | essai humain |
| Accessibilité | mouvement réduit respecté par chaque effet nouveau ; aucune information portée par la seule couleur | relecture |
| Robustesse | 30 minutes de jeu sans fuite mémoire | profil mémoire |

Les essais sur matériel réel n'ont jamais été faits (c'est écrit dans `gallery.md`). Ils conditionnent J6.

---

## 19. Fiche de tâche à remplir par l'exécutant

```text
Tâche : <identifiant et titre>
Fichiers modifiés : …
Champs ou réglages ajoutés : …
Tests ajoutés (nom, fichier) : …
Commandes lancées et résultat : typecheck … / lint … / test:echo … / test:stack …
Robot : jardins … s, marees … s, orage … s, morts …
Captures prises (adresse) : …
Vérifié par test : …
Vu en capture : …
Non vérifié : …
Écarts par rapport au plan et raison : …
```

## 20. Pièges connus

- **Renommer un test** sans mettre à jour `package.json` : le test n'est plus lancé, et `test:stack` échoue.
- **`platformTop` contre `surfaceAt`** : après B1, tout code qui demande « où est le sol sous ce point » doit
  utiliser `surfaceAt`. `platformTop` ne sert plus qu'à l'intérieur de `surfaceAt` et pour les plafonds.
- **Arrêt sur impact** (`stopTime`) : il est désactivé dans les niveaux rythmés (`level.autoRun`). Toute nouvelle
  mécanique qui fige le temps doit passer par `stopTime`, jamais écrire `state.hitstop`.
- **Réapparition** : tout nouvel état du joueur (`sliding`, `hang`, `swing`, `swimming`) doit être remis à zéro
  dans `Core.respawn` et dans `Core.damage`. L'oublier donne un héros accroché à une liane après sa mort.
- **Interpolation du rendu** : `game/loop.ts` interpole la position du joueur entre deux pas. Une téléportation
  (porte, réapparition) doit aussi mettre à jour `state.previous`, sinon le héros traverse l'écran en une image.
- **Robot** : il ne connaît que ce qu'on lui apprend. Chaque verbe nouveau placé sur la route principale demande
  une règle de plus dans `echo-game-bots.ts`. Mettre les verbes difficiles sur les routes facultatives d'abord.
- **Blender** : `tools/blender/run.sh` prend un verrou partagé pour les rendus lourds. Ne pas lancer deux rendus
  en parallèle.
- **Originalité** : ne jamais nommer, dessiner ou composer « comme » un jeu existant. En cas de doute, changer.
