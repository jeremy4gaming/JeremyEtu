# Echo v2 — Le Royaume des Sources (premier royaume ouvert)

Date : 21 novembre 2026. Demande : « un niveau assez grandiose avec de grands espaces et plein de trucs à faire
intéressants […] un monde riche et varié, de grande qualité, qui donne un effet waouh ». Genre retenu : le royaume
ouvert des plateformes 3D (un point d'arrivée central, des quartiers qu'on voit de loin, beaucoup d'objectifs courts,
des secrets partout). **Tout est original** : lieux, habitants, objets, tracé ; aucun nom, personnage, objet, lieu ou
visuel d'un autre jeu.

Le royaume étend et transforme « Le Bois des Sources » : la rivière, la cascade, l'arbre géant, le lac et la Source y
sont gardés, à l'échelle d'un monde (cascade de 42, arbre de 82, lac de 170 × 280).

Adresse : `http://localhost:5182/echo2/index.html?niveau=royaume` (branché par l'agent gameplay dans `Salle.ts` ;
`&debug` pour le panneau de réglages et la globale `__echo2`).
Code : `Scripts/echo2/Kingdom*.ts` (`KingdomRelief.ts` relief, `KingdomKit.ts` outils de pose, un fichier par
quartier, `Kingdom.ts` assemblage). Tests : `tests/echo2/kingdom*.test.ts`.

## 1. Le monde en chiffres

| | |
| --- | --- |
| Étendue | 640 × 640 cases de relief (x, z ∈ [-320 ; 320]) ; zone jouable ~600 × 600, fermée par une couronne de montagnes (jusqu'à ~90) et le Pic |
| Relief | champ de hauteurs (pas de 2 cases, 321 × 321 sommets) d'une fonction pure (`kingdomHeight`) : plaine centrale (3), plateau du Haut-Bois (18), Hauts de la Cascade (44) fendus par une gorge, terrasses des Ruines (12 / 18 / 24), collines des Prés (6 à 30), Pic des Vents (130), cuvette du lac (-8, eau à 0) |
| Eau | deux niveaux : eau basse à 0 (rivière, lac) ; bassin haut à 42 au-dessus de la grande cascade |
| Repères visibles de partout | l'arbre géant (couronne à 100), le Pic des Vents (130), la Tour des Veilleurs (60), l'Aiguille du lac (46), la grande cascade (42 de chute), le Grand Fanal du Gué (24) |
| Brin | course 7,35 c/s ; saut 2,26 (2,73 en course) ; rebord jusqu'à ~3,9 ; plané 6 c/s pour 2,6 c/s de chute (finesse 2,3) |

### Temps de trajet (course à 7,35 c/s ; plané : distance = 2,3 × dénivelé)

| Trajet | Distance | À la course | Au plané |
| --- | --- | --- | --- |
| Gué → pied de la gorge | ~150 | 20 s | — |
| Gué → pied de l'arbre géant | ~180 | 25 s (dont la rampe du plateau) | — |
| Gué → rive du lac | ~120 | 16 s | — |
| Gué → entrée des Ruines | ~190 | 26 s | — |
| Gué → cœur des Prés | ~140 | 19 s | — |
| Gué → départ de la route du Pic | ~170 | 23 s | — |
| Route du Pic (24 → 70) | ~390 | 55 s | — |
| Couronne de l'arbre (100) → Gué | ~180 | — | 30 s (portée 190) |
| Sommet du Pic (130) → Gué | ~245 | — | 41 s (portée 290) : on peut traverser le royaume d'un seul vol |
| Sommet de la cascade (44) → lac | — | — | portée ~95 |

Traverser le royaume d'un bord à l'autre : ~80 s de course. Aucun quartier à plus de 30 s du Gué ; 18 lanternes
servent de points de relève et de voyage rapide (carte du menu pause, mécanique de l'agent gameplay).

## 2. Le fil principal : « Réveiller la Source »

La Source s'est tue ; ses eaux se sont retirées en Gouttes de Source dispersées dans le royaume. Les habitants
(espèces de `mecaniques.md` : moussins, galets, flûtiaux, lanterniers) accueillent Brin au Gué.

1. **Le Gué des Lanternes** (arrivée) : Mère Galène (un galet) raconte la Source ; Lumet (lanternier) explique les
   lanternes et le voyage rapide.
2. **Quatre Grandes Gouttes**, une sur chacun des quatre sommets : la Couronne de l'arbre géant (Haut-Bois), le
   Seuil de la grande cascade (Gorge), l'Aiguille (Lac), le Sommet du Pic (Pic des Vents). Ordre libre ; chaque
   quartier est jouable dès l'arrivée.
3. **L'énigme des quatre vasques** (Ruines) : quatre plaques autour du sanctuaire, à enfoncer d'une attaque plongeante,
   ouvrent la porte de l'enceinte (`switches` groupe 1, `doors`). Ouvrir la porte avec les quatre Grandes Gouttes
   demanderait un drapeau « compte de Gouttes » (voir Demandes).
4. **Le Grondebois** (gardien de `mecaniques.md`) attend dans l'arène, derrière la porte.
5. **L'arche de la Source** : l'arrivée (écran de fin), puis le royaume reste ouvert pour finir la collection.

## 3. Les quartiers

Difficulté : ★ promenade, ★★ quelques sauts précis, ★★★ enchaînements, ★★★★ maîtrise (rebords, saut mural, plané).

### 0 · Le Gué des Lanternes (centre, altitude 3) ★
Ambiance : prairie ouverte de part et d'autre de la rivière, lanternes de papier, ponts de rondins ; de là, on voit
les six quartiers. Mécaniques : ponts, pierres de gué, tronc flottant, champignons, cosses. Point de vue : le Grand
Fanal (24). Objectifs : n° 1 à 7.

### 1 · La Gorge de la Cascade (nord-ouest) ★★★
Ambiance : une fente de 40 de haut dans le plateau des Hauts ; la rivière au fond, la grande cascade (42 de chute)
qui tonne au bout, embruns, parois moussues. Mécaniques : corniches et rebords, saut mural dans une cheminée,
radeau-ascenseur le long de la paroi, nénuphars du bassin haut, pont rompu. Points de vue : le Seuil de la cascade
(44) avec toute la gorge en enfilade ; le Rocher du Guetteur. Objectifs : n° 8 à 16.

### 2 · Le Haut-Bois et le village perché (nord) ★★ → ★★★★
Ambiance : plateau forestier (18) dominé par l'arbre géant ; le village des habitants accroché à ses branches
(plates-formes à 34, 50, 66, 82, couronne à 100). Mécaniques : escaliers de branches, ascenseur à seau (navette
verticale 18 → 50), champignons, cercle de tremplins, plané depuis la couronne. Points de vue : la Couronne (100), la
plus belle vue du royaume vers la gorge et le lac. Objectifs : n° 17 à 26.

### 3 · Le Lac Miroir (est) ★★
Ambiance : une immense nappe calme semée d'îles, l'Aiguille de roche au centre, l'horizon des montagnes. Mécaniques :
nénuphars qui s'enfoncent, troncs et radeaux qui font la navette, plané d'île en île depuis l'Aiguille. Point de vue :
l'Aiguille (46). Objectifs : n° 27 à 35.

### 4 · Les Ruines de la Source (sud-est) ★★★
Ambiance : terrasses de pierre ancienne (12, 18, 24), colonnades, aqueduc, la Tour des Veilleurs (60) et le
sanctuaire de la Source. Mécaniques : poutres étroites (aqueduc), labyrinthe de colonnes, plates-formes mobiles au-dessus
du gouffre, crypte, énigme des vasques (interrupteurs, à venir), le Gardien (à venir). Point de vue : la Tour.
Objectifs : n° 36 à 44.

### 5 · Les Prés Venteux (sud-ouest) ★ → ★★★
Ambiance : collines rondes en fleurs, vent dans les herbes, menhirs, la Grande Girouette sur la plus haute colline.
Mécaniques : champignons-tremplins en chaîne vers un rocher perché, buissons et cosses en nombre, courses de colline en
colline (courants d'air ascendants de l'agent gameplay à poser ici). Point de vue : la Girouette. Objectifs : n° 45 à 53.

### 6 · Le Pic des Vents (ouest) ★★ → ★★★★
Ambiance : la montagne qui ferme l'ouest ; une route taillée dans le flanc fait presque le tour du pic jusqu'au
Belvédère (70), puis des corniches de roche et des tremplins montent au sommet (130). Mécaniques : longue route
(panoramas tournants), cheminée à saut mural, escalier de corniches, plané du sommet sur tout le royaume. Points de
vue : le Belvédère, le Sommet. Objectifs : n° 54 à 61.

### 7 · Les Grottes Lumineuses (sous la Butte Creuse, sud) ★★
Ambiance : une salle souterraine sous un toit de roche, piliers et cristaux qui luisent, un puits de lumière vers le
haut de la butte. Mécaniques : navettes au-dessus d'une faille, coques qui bouchent une galerie, montée au puits.
Objectifs : n° 62 à 67.

## 4. Les objectifs (75 Gouttes de Source)

Natures : **G** Grande Goutte (fil principal), **S** sommet ou point de vue, **D** défi chronométré (fleur et rosée),
**C** course (borne de départ, cercle d'arrivée), **O** cosse dorée, **P** passage de plateformes, **X** secret,
**M** maîtrise (rebords, saut mural, plané précis), **Q** quête d'un habitant, **E** énigme, **B** gardien. Chaque objectif
est un objet `drop` (Goutte de Source) et une entrée du journal (`objectives`, titre et indice) ; ceux de défi, course,
quête, énigme et gardien n'apparaissent qu'à leur drapeau (`after`). La liste fait foi dans le code
(`buildKingdomPlan().goals`), testée.

| Quartier | Objectifs |
| --- | --- |
| Gué (9) | Sommet du Grand Fanal S · cosse dorée du pied du pont O · toit du moulin (roue-ascenseur) P · nid du vieux saule (deux champignons) P · tronc creux X · défi de la Place D (16 s) · course des deux ponts C (22 s) · graines de Mère Galène Q (5 à rapporter) · toupie de Tourbe Q (aller voir le Fanal) |
| Gorge (9) | **Seuil de la cascade** G · derrière la grande cascade X · Pont Rompu M (deux brèches de 4 à 44 de haut) · Rocher du Guetteur M (plané) · niche de la paroi O · cheminée M (saut mural, 12) · radeau de la paroi P (navette 30 de haut) · défi des Rapides D (14 s) · îlot du bassin haut P |
| Haut-Bois (11) | **Couronne de l'arbre géant** G (98) · cosse dorée des racines O · toit de la maison du chef P · nid suspendu M · défi des branches D (20 s) · Plate-forme du Héron M (plané depuis 82) · plume de Roselin Q · cercle des tremplins P · souche creuse X · coques du sous-bois O · course du plateau C (31 s) |
| Lac (9) | **L'Aiguille** G (46) · course des îles C (plané, 20 s) · Rocher aux Mouettes M · île lointaine P (tronc) · plate-forme du radeau P · cosse dorée de l'île du nord O · défi des nénuphars D (24 nénuphars, 16 s) · îlot aux nénuphars P · arche de pierre S |
| Ruines (12) | Tour des Veilleurs S (60) · cœur du labyrinthe X · bout de l'aqueduc M (poutre de 1) · dalles du gouffre P (rythmées) · colonnes brisées P · cosse dorée de la crypte O · toit du temple S · énigme des vasques E · le Grondebois B · défi de l'Escalier D (16 s) · course des terrasses C (19 s) · Vieux Pierrot au sanctuaire Q (escorte) |
| Prés (10) | Grande Girouette S · Rocher Perché P · cosse dorée du champ de fleurs O (une sur dix) · terrier sous la dalle X · défi des fleurs D (fleurs-rebonds, 12 s) · grand menhir M (rebord) · Colline aux Échos S · coques des Ronceurs O · course des collines C (25 s) · trèfles de Trèfle Q (4) |
| Pic (9) | **Sommet du Pic** G (~130 : corniches ou courant d'air) · défi de la route D (24 s) · niche sous la route X · arche de roche P · cosse dorée du surplomb O · cheminée du Pic M · nid du vent M (plané depuis le sommet) · cairn du Belvédère S · fleurs de l'Ermite Q (3) |
| Grottes (6) | la faille P (plateaux tournants) · galerie des coques X · cœur de cristal P · puits de lumière S · cosse dorée de l'alcôve O · défi des lueurs D (14 s) |

Répartition : 4 G, 8 S, 8 D, 5 C, 10 O, 15 P, 7 X, 10 M, 6 Q, 1 E, 1 B. En plus : 527 éclats (rubans du Gué vers chaque
quartier, cercles autour des secrets, lignes de saut), 79 cachettes (cosses, coques, buissons), 12 objets de quête,
18 Ronceurs.

## 5. Lanternes (relève et voyage rapide)

18 lanternes nommées, toutes sur la terre ferme : le Gué · le Gué, rive nord · le pied de la gorge · le fond de la
gorge · le Seuil · la rampe du Haut-Bois · le pied de l'arbre · le village perché (50) · la rive du lac · l'île de
l'Aiguille · l'entrée des Ruines · le Sanctuaire · le cœur des Prés · la Girouette · le départ de la route · le
Belvédère · le Sommet · les Grottes.

## 6. Décor « squelette » (pour l'agent du décor, phase 2)

Le niveau pose des marqueurs (`decor`) que le décor habillera (ressources 4K) : `biome:gue|gorge|hautbois|lac|ruines|
pres|pic|grottes` (centre et rayon `w`), `giantTree` (h 80, w 16), `waterfall` (grande cascade, w 22, h 42), `arch` et
`spring` (la Source), `lantern`, `tower` (Grand Fanal, Tour des Veilleurs, Girouette), `needle` (Aiguille du lac,
aiguille du nid du vent), `mill`, `hut` (village), `ruin`, `vasque`, `crystal`, `menhir`, `cairn`, `stump`, `tree`,
`sign`, `raceGate` (bornes de course). Les boîtes ont leur habillage (`kind`) : `cliff`, `stone`, `log`, `branch`,
`crown`, `mushroom`, `pad`, `drift`, `raft`, `husk`, `shell`, `hidden` (tronc de l'arbre géant, mât de la Girouette,
murs du bord du monde).

## 7. Demandes

À l'agent gameplay (rendu et mécaniques) :
- **Eau** : `Water.ts` pose un plan unique de 1400 × 1400 à la plus basse surface ; vu des hauteurs (sommet du Pic,
  couronne), il apparaît comme un miroir par-dessus le relief au loin. Le royaume a maintenant 58 boîtes d'eau basse
  (là où le relief passe sous 0) et deux boîtes du bassin haut à 42, que le rendu ne montre pas (un seul niveau d'eau).
- **Brume et lointain** : au-delà de ~150 cases tout se fond en blanc ; l'arbre géant, le Pic, la Tour et l'Aiguille
  doivent rester lisibles de l'autre bout du royaume (brume réglée pour 600 cases, LOD du relief jusqu'à 450).
- Drapeau « compte de Gouttes » (`drops:4`, ou `after` sur une porte) pour ouvrir le sanctuaire avec les quatre
  Grandes Gouttes (`gorge-seuil`, `bois-couronne`, `lac-aiguille`, `pic-sommet`).
- Fleurs-rebonds, courants d'air, tyroliennes, courses, habitants, gardien, plateaux tournants et dalles rythmées
  sont posés avec l'API de `mecaniques.md` ; le combat du Grondebois dans cette arène n'est pas joué par mes tests.

À l'agent du décor : habiller chaque `biome` ; faire de l'arbre géant (tronc, couronne de feuillage autour de
l'escalier), du Pic, de la Tour, de l'Aiguille et de la grande cascade des monuments ; remplacer les boîtes `cliff`
nues (piliers, corniches, enceinte, labyrinthe) par de la roche et de la pierre taillée ; forêt dense du Haut-Bois,
prairies fleuries, cristaux lumineux sous la Butte ; horizon au-delà de la couronne de montagnes.

## 8. État (21/11/2026)

Construit : relief (`KingdomRelief.ts`, 321 × 321 sommets, construit en ~0,3 s), les huit quartiers, 75 Gouttes,
18 lanternes, 7 habitants (5 quêtes), 5 courses, 8 défis, 1 énigme, 1 gardien, 5 courants d'air, 2 tyroliennes,
3 fleurs-rebonds, 1 courant d'eau, 9 plateformes rythmées, 40 plateformes vivantes, 487 boîtes. Le royaume se charge
et se joue dans le navigateur (`?niveau=royaume`, aucune erreur console).

Vérifié par le joueur-test (vraie simulation, `DEFAULT_TUNING`, `tests/echo2/kingdom-play.test.ts`, 11 tests) :
départ → pont → Grand Fanal (< 20 s) ; les sept escaliers en spirale jusqu'à leur Goutte (Fanal, Tour des Veilleurs,
Girouette, cristal, Aiguille, arbre géant jusqu'à 98) ; le Seuil (pilier, passerelle, sept pierres sur le bassin) ;
quatre planés de précision (Guetteur, Héron, Mouettes, nid du vent) ; toute la route du Pic (24 → 70, < 75 s) puis
le sommet par les 28 corniches ; la navette du lac jusqu'à l'Aiguille ; la course des îles gagnée en planant ; la
faille des grottes ; le labyrinthe suivi à pied jusqu'au cœur ; quatre secrets atteignables à pied ; les quatre
plaques ouvrent la porte et l'arche termine le royaume. Vérifié sans jouer (`kingdom.test.ts`, 6 tests) : échelle et
relief, ≥ 50 Gouttes de toutes natures dans les huit quartiers, chaque objet au-dessus d'un sol, hors des boîtes et
de l'eau, chaque Goutte à moins de 1,5 de son appui, lanternes sur la terre ferme, eau qui ne déborde pas, mécaniques
posées et boîtes mobiles marquées vivantes.

Pas encore joués par un test (placés et vérifiés statiquement seulement) : défis et courses autres que la course des
îles, quêtes, combat du Grondebois, Pont Rompu, cheminées, radeaux de la gorge et du moulin, tremplins, nid suspendu,
nénuphars du lac et du bassin, aqueduc, dalles du gouffre, colonnes brisées, puits de lumière, galerie des coques,
niche de la route, toit de la maison du chef, temple. Manette en main : à faire.
