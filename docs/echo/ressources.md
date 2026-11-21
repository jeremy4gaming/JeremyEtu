# Echo v2 — Bibliothèque de ressources AAA (textures 4K, ciels HDR, modèles en LOD)

Date : 21 novembre 2026. Demande : « des assets de très grande qualité, 4K, comme un vrai jeu AAA ; le plus beau jeu
possible en ultra ». Règles générales : `rendu-webgpu.md` (§ 5 et 6), charte des matières : `matieres.md`.

- **Catalogue en code** : `Scripts/echo2/AssetCatalog.ts` (données pures, sans Three.js : le jeu et les outils lisent
  la même liste). Recherche : `forDistrict('ruines')`, `texturesOf('falaise')`, `modelsOf('arbre')`, `textureById()`.
- **Partage site / cache** : `wwwroot/assets/echo2/lib/` ne contient **que ce qu'utilise le jeu** (ressources
  marquées `core` dans le catalogue). Le reste du catalogue, déjà encodé, attend dans `.cache/echo2-assets/built/`
  (non versionné). Pour l'utiliser : marquer `core: true` dans `AssetCatalog.ts`, relancer l'outil (déplacement sans
  réencodage, `split.ts`). Une ressource dont on retire la marque repart dans le cache.
- **Outil** : `node tools/echo2_assets.ts [tex|sky|models|ruins|manifest|all] [--tiers 1k,2k,4k] [--only a,b]
  [--core] [--force] [--parallel 2]` (prérequis du 4K : `brew install basis_universal`). Sources en cache dans
  `.cache/echo2-assets/` (non versionné). Liste des sources et licences produite : `wwwroot/assets/echo2/lib/SOURCE.md`.
- **Chargement** : `Assets.ts` (palier courant, manifestes, repli), `Pbr.ts` (textures du terrain et de la nature),
  `PropLoad.ts` + `Props.ts` (modèles), `Sky.ts` (`hdrSkyUrl`, ciel au palier).

## 1. Paliers de qualité

| Préréglage | Textures | Ciel HDR | Modèles (LOD0 jusqu'à) | Cible |
| --- | --- | --- | --- | --- |
| ultra | 4K (couleur et normales UASTC → BC7/ASTC) | 4K | 45 cases | aucune contrainte d'i/s |
| haute | 4K (2K si l'appareil annonce < 8 Go) | 4K | 30 cases | ≥ 30 i/s |
| moyenne | 2K (couleur ETC1S, normales UASTC) | 2K | 20 cases | ≥ 60 i/s |
| basse | 1K (ETC1S, normales UASTC) | 1K | 8 cases | ≥ 120 i/s |

- Fichier manquant (le 4K n'est pas versionné) : repli automatique sur le palier inférieur (`resolveTier`), puis sur
  le JPG 1K si le transcodeur KTX2 échoue.
- Changer de préréglage en jeu (`setAssetQuality`, appelé par `Dressing.setQuality`) : chaque abonné charge la
  nouvelle version, l'échange **d'un coup** (les trois cartes d'une matière ensemble) puis rend l'ancienne au cache
  à compteur de références, qui libère sa mémoire GPU (`texture.dispose()`). Le ciel est rechargé et l'éclairage
  d'ambiance (PMREM) recalculé ; l'ancien est libéré.
- LOD des modèles : chaque tranche instanciée de 60 cases prend le niveau de détail de sa distance à la caméra
  (`lodFor`), sans allocation par image.

### Encodage (Basis Universal, `tools/echo2-assets/encode.ts`)

| Carte | 1K | 2K | 4K |
| --- | --- | --- | --- |
| Couleur (sRGB) | ETC1S q95 | ETC1S q95 | UASTC niveau 2 + RDO 2 + Zstandard 18 |
| Normales (linéaire) | UASTC + RDO 2 | UASTC + RDO 2 | UASTC + RDO 3 |
| Rugosité seule | ETC1S linéaire | ETC1S linéaire | ETC1S linéaire |
| ARM des modèles | ETC1S | UASTC + RDO 2 | UASTC + RDO 3 |

Mipmaps générés par l'encodeur (filtre de Kaiser) ; filtrage anisotrope 16×. Les textures du terrain sont retournées
verticalement (même convention que le chargeur d'images) ; celles des modèles non (convention glTF).

### Modèles et niveaux de détail (`tools/echo2-assets/models.ts`)

- LOD0 : la source jusqu'à 150 000 triangles ; LOD1 : un quart (≤ 30 000) ; LOD2 : ≤ 4 000. Simplification
  meshoptimizer (`simplifyPrimitive`, bords libres, erreur 0,2 % / 1 % / 4 %).
- Feuillage en cartes (matière à transparence) : on **éclaircit** au lieu de déformer — une part des îlots de
  triangles (cartes entières) est retirée, celles qui restent sont agrandies de 1/√part (≤ 1,6) autour de leur centre.
- Chaque `lod<n>.glb` est sans texture (meshopt, positions en flottants) ; `extras.echo2` de chaque matière donne
  ses textures (Poly Haven : couleur, normales, ARM ; pièces générées : une texture PBR du catalogue).
- Au loin : imposteurs octaédriques (`Impostors.ts`), inchangés.

## 2. Catalogue

Familles de textures (Poly Haven, CC0 ; « ★ » : utilisée par le Bois des Sources) :

| Famille | Textures |
| --- | --- |
| Sols forestiers | forest_ground_04 ★, forrest_ground_01, forest_leaves_02, brown_mud_leaves_01, forrest_ground_03 (aiguilles), dirt_floor, roots |
| Mousse, herbe | leafy_grass ★, sparse_grass, grass_path_2 |
| Terre, boue | brown_mud_rocks_01 ★, mud_forest, brown_mud_02, dirt |
| Sable | coast_sand_01, damp_sand |
| Galets | ganges_river_pebbles, dry_river_pebbles, river_small_rocks |
| Falaises | cliff_side ★, rock_face_03, dry_riverbed_rock, rock_boulder_dry, dark_rock, tiger_rock |
| Roche moussue | mossy_rock ★, lichen_rock, rock_pitted_mossy, coast_sand_rocks_02 |
| Écorces | bark_brown_02 ★, bark_brown_01, bark_willow_02, pine_bark, tree_bark_03, sakura_bark |
| Pierre taillée, ruines | stone_brick_wall_001, medieval_blocks_03, castle_brick_broken_06, mossy_cobblestone, stone_tiles_02, white_sandstone_blocks_02 |
| Bois | weathered_planks, wooden_rough_planks, wood_trunk_wall, rough_wood |
| Feuilles mortes | forest_leaves_03, dry_decay_leaves |
| Neige | snow_02, snow_01 |

Ciels HDR (« pure sky », sans sol) : midi kloofendal_48d_partly_cloudy ★, matin brumeux kloofendal_misty_morning,
matin clair qwantani_morning, couvert kloofendal_overcast (pluie), crépuscule qwantani_dusk_2, coucher
belfast_sunset, nuit qwantani_night, neige snow_field.

Modèles : rochers (rock_moss_set_01/02 ★, rock_07 ★, rock_09, boulder_01, stone_01, namaqualand_boulder_02), falaises
(rock_face_01 ★, rock_face_02, namaqualand_cliff_02, mountainside), arbres (jacaranda_tree, island_tree_02,
fir_sapling, pine_sapling_small), souches et troncs (tree_stump_02, dead_tree_trunk_02), racines (root_cluster_01,
pine_roots), plantes et fleurs (fern_02 ★, shrub_03 ★, nettle_plant ★, weed_plant_02 ★, shrub_sorrel_01 ★, shrub_01,
shrub_02, dandelion_01, periwinkle_plant, flower_gazania, flower_empodium), couvre-sol (dry_branches_medium_01 ★,
moss_01, bark_debris_01), village (modular_wooden_pier, wooden_barrels_01, wooden_crate_01, wooden_bucket_01), ruines
générées (ruin_column, ruin_wall, ruin_arch, ruin_steps).

### Par quartier (extrait de `forDistrict`)

| Quartier | Sols | Parois | Modèles phares | Ciel |
| --- | --- | --- | --- | --- |
| Gorge de cascade | brown_mud_rocks_01, ganges_river_pebbles, damp_sand | dry_riverbed_rock, rock_face_03, rock_pitted_mossy | rock_face_02, namaqualand_cliff_02, dead_tree_trunk_02, boulder_01 | matin brumeux |
| Canopée, village perché | forest_leaves_02, forrest_ground_01, roots | tree_bark_03 (arbre géant), wood_trunk_wall | modular_wooden_pier, barrels, crate, bucket, root_cluster_01, moss_01 | matin brumeux |
| Lac et îles | coast_sand_01, damp_sand, brown_mud_02 | coast_sand_rocks_02, bark_willow_02 | island_tree_02, jacaranda_tree, rock_09, pier | midi, crépuscule |
| Ruines anciennes | grass_path_2, dirt_floor, mossy_cobblestone | stone_brick_wall_001, medieval_blocks_03, castle_brick_broken_06 | ruin_column/wall/arch/steps, stone_01, periwinkle_plant | crépuscule, couvert |
| Prairies, collines | leafy_grass, sparse_grass, forest_leaves_03 | rock_boulder_dry | dandelion_01, flower_gazania, flower_empodium, shrub_01, boulder_01 | midi, matin clair |
| Falaise, montagne | forrest_ground_03, sparse_grass, snow_02/01 | rock_face_03, cliff_side, lichen_rock | mountainside, namaqualand_cliff_02, fir_sapling, pine_sapling_small, pine_roots | coucher, neige |
| Grottes lumineuses | forest_leaves_02 | dark_rock, tiger_rock, castle_brick_broken_06 | ruin_wall, moss_01 | nuit |

Ce qui reste à produire ou générer : textures de détail et masques de mélange (aujourd'hui `Detail.ts`, procédural),
cristaux et champignons lumineux des grottes (procéduraux dans le code), cordes et passerelles du village (à
modéliser).

> **Décision du 21/11/2026 : tout est versionné dans git normal (1K, 2K et 4K, sans LFS).** Les sections ci-dessous sur LFS ne sont plus d'actualité.

## 3. Poids, mémoire et dépôt

Mesuré le 21/11/2026 (niveau du Bois des Sources ; `node tools/echo2_assets.ts manifest`).

| Palier | Dans le site | Versionné | Contenu |
| --- | --- | --- | --- |
| 1K + géométrie | 57,6 Mo | oui | 6 textures (KTX2 + JPG de repli), 10 modèles (LOD0-2 + textures), ciel 1K |
| 2K | 100,2 Mo | oui | les mêmes en 2K, ciel 2K |
| 4K | 517,5 Mo | **non** (`lib/.gitignore`) | les mêmes en 4K, ciel 4K (20 Mo) |
| Catalogue hors jeu (cache) | 2,0 Go | non (`.cache/`) | 43 autres textures × 3 paliers, 7 autres ciels, ruines générées |

Plus gros fichier versionné : 5,2 Mo (aucun au-dessus de 50 Mo ; le plus gros 4K fait 21 Mo). Le dossier
`assets/echo2/polyhaven/` (66 Mo, ancien 1K) est supprimé : le jeu ne lit plus que la bibliothèque.

Mémoire GPU des ressources du niveau (estimation du cache, `await __echo2assets.stats()` en mode `?debug`) :
ultra/haute 896 Mo, moyenne 224 Mo, basse 56 Mo (budgets du catalogue : 1 400 / 420 / 120 Mo). Téléchargé au
lancement : basse 21 Mo, haute 353 Mo, ultra 364 Mo.

### Stratégie de dépôt (à décider avant tout push)

1. **Recommandé : Git LFS pour le 2K et le 4K**, le 1K reste en git normal (le jeu marche sur un clone sans LFS, en
   1K). Commandes (une fois `brew install git-lfs`) :

   ```sh
   git lfs install
   git lfs track "src/MudBlazorWebAppJeremyEtu.Client/wwwroot/assets/echo2/lib/**/2k/**" \
                 "src/MudBlazorWebAppJeremyEtu.Client/wwwroot/assets/echo2/lib/**/4k/**" \
                 "src/MudBlazorWebAppJeremyEtu.Client/wwwroot/assets/echo2/lib/sky/*_2k.hdr" \
                 "src/MudBlazorWebAppJeremyEtu.Client/wwwroot/assets/echo2/lib/sky/*_4k.hdr"
   # retirer les lignes 4K de lib/.gitignore (le manifeste local-4k.json devient manifest-4k.json :
   # isVersioned() de tools/echo2-assets/manifest.ts renvoie alors true pour le 4K), puis :
   node tools/echo2_assets.ts manifest
   git add .gitattributes src/MudBlazorWebAppJeremyEtu.Client/wwwroot/assets/echo2/lib
   ```

   Coût : ~158 Mo en git normal deviennent ~58 Mo + ~620 Mo en LFS (quota GitHub gratuit : 10 Go de stockage).
2. **Sans LFS : téléchargement par script** (état actuel) : 1K et 2K versionnés (158 Mo), 4K reconstruit sur chaque
   machine et au déploiement :

   ```sh
   brew install basis_universal          # encodeur KTX2 (une fois)
   cd src/MudBlazorWebAppJeremyEtu.Client
   node tools/echo2_assets.ts all --core # ~25 min la première fois (téléchargement Poly Haven + encodage)
   ```

   Variante plus légère : ne versionner que le 1K (58 Mo) et produire 2K + 4K par le script (ajouter `2k` à la règle
   de `isVersioned`).
3. Pour la production : publier le dossier `lib/` complet (ou seulement le 4K) sur un CDN ou en pièce jointe d'une
   version GitHub, et le récupérer au déploiement ; le jeu se replie seul sur le palier inférieur si un fichier manque.

## 4. Limites connues

- Le 4K pèse 360 Mo au lancement en ultra : en ligne, il faudra démarrer en 1K puis monter au palier choisi après la
  première image (le changement de palier à chaud existe déjà).
- `renderer.info` grossit après un aller-retour ultra → basse → ultra : le cache des ressources, lui, reste stable
  (74 entrées, aucune 4K en basse) ; ce sont les cibles de rendu de la chaîne d'image qui s'accumulent (28 → 39).
- Le gain du 4K se voit de près (sente, galets, écorce) ; à la distance de caméra habituelle il est modeste, car la
  répétition des textures (2 m) est inchangée. Agrandir les textures sur 4 à 8 m (moins de répétition à densité
  égale) et ajouter des masques de mélange relève du terrain (`Terrain.ts`).
