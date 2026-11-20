# Echo v2 — Monde 1 : « Le Bois des Sources »

Date : 20 novembre 2026. Premier niveau d'Echo v2, demandé tôt (« un premier niveau monde forêt avec l'eau, level
design et graphisme impressionnants comme Mario Odyssey ou Astro Bot »). Il prend de l'avance sur les étapes 4 à 6 de
la feuille de route ; il reste à valider manette en main. Tout est original : tracé, formes, couleurs (guide de style,
palette « vert-jade brumeux »). Seul emprunt : le Ronceur, modèle animé d'Echo v1.

Adresse : `http://localhost:5182/echo2/index.html?niveau=foret` (ajouter `&debug` pour le panneau de réglages).

## Tracé (environ 210 cases, de 3 à 5 minutes)

| Zone | Ce qu'on y fait |
| --- | --- |
| 1 · La Clairière | Départ au calme, ruban d'éclats, premier champignon-tremplin vers un rocher bonus |
| 2 · Le Gué | La rivière de pierre en pierre puis sur des nénuphars ; un tronc tombé cassé (vide de 4) comme second chemin ; un Ronceur sur l'autre rive ; jalon 1 |
| 3 · La Cascade | Falaise de 9 : corniches (3,2 puis 6,2 puis 9) ou champignon géant ; derrière le rideau d'eau, une grotte et le souvenir n° 1 ; jalon 2 au sommet |
| 4 · Le Haut-Bois | L'arbre géant : quatre champignons-étagères en spirale (tous les 3 de haut), la couronne à 24 et le souvenir n° 2 ; deux Ronceurs sur le plateau |
| 5 · Le Grand Plané | Jalon 3 au bord ; planer de la falaise jusqu'à l'îlot, rebondir sur son champignon, replaner jusqu'à l'île ; le souvenir n° 3 sur un îlot à l'écart |
| 6 · La Source | L'île de l'arche (un Ronceur) ; l'arche et la vasque lumineuse terminent le niveau |

Mécaniques ajoutées (`World.ts`) : eau (une feuille de vie, retour au jalon), jalons (lanternes qui s'allument),
champignons-tremplins (×1,4 après une attaque plongeante, plané possible ensuite), Ronceurs (écrasés en sautant
dessus, battus d'une frappe ou d'une attaque plongeante ; les toucher coûte une feuille, avec recul et 2 s
d'invincibilité), arrivée (écran de fin : temps, éclats, souvenirs, « Rejouer »). Titre du monde au lancement.

Vérifié par un joueur-test qui joue les passages clés avec la vraie simulation (`tests/echo2/forest.test.ts`) : gué,
tronc cassé, falaise par les deux chemins, arbre géant jusqu'à la couronne, grand plané complet, Ronceurs, eau,
arrivée. Corrections de level design trouvées ainsi : pierres de gué trop décalées (un départ en biais ne se
rattrapait pas en l'air), branches trop minces (on passait dessous et on s'y cognait au lieu d'en saisir le bord),
dernier rebord de la couronne trop haut de 0,5 (7 centièmes de marge).

## Graphismes

| Élément | Fichier |
| --- | --- |
| Ciel en dégradé, halo du soleil, nuages, collines dans la brume ; éclairage d'ambiance tiré du ciel (IBL) | `Sky.ts` |
| Terres en masses arrondies (dessus de mousse exactement à la collision, flancs qui plongent dans l'ombre), pierres, nénuphars, tronc, champignons-étagères, couronne, champignons-tremplins qui s'écrasent | `Terrain.ts` |
| Textures générées (mousse, roche, écorce), projection triplanaire | `Detail.ts` |
| Herbe dense instanciée (jusqu'à 28 brins/case²), vent, chemin de mousse rase | `Grass.ts` |
| Arbres en cartes de feuilles, sapins, buissons, fougères, fleurs, roseaux, rochers, arbre géant, arche, forêt lointaine, vent | `Nature.ts`, `Foliage.ts` |
| Eau animée (vagues, reflet du ciel, éclats du soleil, écume calculée le long des rives), cascade, ruisseau, bruine | `Water.ts` |
| Lucioles, rayons de soleil, pollen, lanternes des jalons, colonne de lumière de la Source, Ronceurs | `Ambience.ts` |
| Halo lumineux, vignettage ; occlusion ambiante (GTAO) en Ultra | `Post.ts` |
| Caméra qui se rapproche devant un obstacle, puis reprend sa distance | `Camera.ts` |
| Matières numérisées (Poly Haven, CC0) : herbe, sente de terre forestière, roche moussue, écorce, en projection triplanaire PBR (couleur, normales, rugosité) | `Pbr.ts` |
| Ciel photographié (HDR) en fond et en éclairage d'ambiance, tourné vers le soleil du niveau ; brume de la couleur de son horizon | `Sky.ts` |
| Rochers moussus, souches et fougères numérisés (Poly Haven, CC0), instanciés | `Props.ts` |
| Lac prolongé jusqu'à une rive lointaine boisée | `Water.ts`, `Nature.ts` |

Performances mesurées (MacBook, écran 120 Hz) : Moyenne et Haute 120 i/s, Ultra environ 50 i/s (occlusion ambiante).

Ressources externes : `wwwroot/assets/echo2/polyhaven/` (30 Mo, liste dans `SOURCE.md`), récupérées par
`tools/polyhaven_fetch.py`.

## Rendu WebGPU (20/11/2026)

Echo v2 passe à `WebGPURenderer` (repli WebGL 2 automatique), comme Echo v1 et Journey : 100 % des matières et effets
personnalisés sont en TSL, aucun GLSL.

- Moteur : `View.ts` (haute performance, perte du GPU gérée par `shared/GpuLoss.ts`, rien n'est dessiné avant
  l'initialisation du GPU).
- Post-traitement (`Post.ts`, `RenderPipeline`) : basse = rendu direct ; moyenne = SMAA ; haute = + halo (seuil 1,0 :
  seule la lumière HDR rayonne) ; ultra = + GTAO appliqué à la seule lumière d'ambiance (`builtinAOContext`).
  Vignettage léger ; tons ACES ; SMAA en dernier, sur l'image sRGB. La salle d'essai en profite aussi.
- Matières : triplanaire PBR (`Pbr.ts`) et détail (`Detail.ts`), vent de la végétation (`Nature.ts`), ciel de secours
  (`Sky.ts`), herbe (`Grass.ts`) qui **se couche au passage de Brin**.
- Eau (`WaterMaterials.ts`, `Water.ts`) : une seule surface pour tout le niveau (plus de jonction entre étendues), une
  carte de l'eau (rivage, courant, force des vagues) ; reflet physique du ciel HDR et du soleil, **réfraction du fond**
  et absorption selon l'épaisseur d'eau réelle (profondeur de la scène), courant à deux phases, écume des rives.
  Cascade : filets qui accélèrent, lèvre blanche, mousse, bords déchirés ; bruine et brume au pied.
- Particules (`Sprites.ts`) : sprites instanciés (WebGPU ne dessine les points qu'à 1 pixel) pour la poussière, les
  étincelles, les lucioles, le pollen et la bruine.

Mesuré (MacBook, onglet Chrome) : haute 105-120 i/s, ultra environ 56 i/s ; comme avant la migration.

## Reste à faire

- Validation manette en main ; durée réelle et difficulté à mesurer.
- Sons et musique (étape 7) ; Ronceurs à doter de leur propre réaction (aujourd'hui : patrouille simple).
- Cartes de feuilles aussi pour les sapins ; Brin qui s'estompe quand la caméra se colle à lui.
