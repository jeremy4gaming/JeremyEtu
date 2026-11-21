# Echo v2 — Monde 1 : « Le Bois des Sources »

Date : 20 novembre 2026. Premier niveau d'Echo v2, demandé tôt (« un premier niveau monde forêt avec l'eau, level
design et graphisme impressionnants comme Mario Odyssey ou Astro Bot »). Il prend de l'avance sur les étapes 4 à 6 de
la feuille de route ; il reste à valider manette en main. Tout est original : tracé, formes, couleurs (guide de style,
palette « vert-jade brumeux »). Seul emprunt : le Ronceur, modèle animé d'Echo v1.

Adresse : `http://localhost:5182/echo2/index.html?niveau=foret` (ajouter `&debug` pour le panneau de réglages).

**Suite (21/11/2026)** : le Bois des Sources est étendu en un monde ouvert de 600 × 600, « Le Royaume des Sources »
(`?niveau=royaume`, `Kingdom*.ts`) : plan, objectifs et état dans `royaume-sources.md`. Ce niveau-ci reste jouable
tel quel (`buildForest()` inchangé) comme parcours d'initiation.

## Tracé (environ 210 cases, de 3 à 5 minutes)

| Zone | Ce qu'on y fait |
| --- | --- |
| 1 · La Clairière | Départ au calme, ruban d'éclats, premier champignon-tremplin vers un rocher bonus ; premier défi (n° 4) |
| 2 · Le Gué | La rivière de pierre en pierre puis sur des nénuphars ; un tronc tombé cassé (vide de 4) comme second chemin ; un Ronceur sur l'autre rive ; jalon 1 |
| 3 · La Cascade | Falaise de 9 : corniches (3,2 puis 6,2 puis 9), champignon géant ou radeau ; derrière le rideau d'eau, une grotte et le souvenir n° 1 ; cosse dorée (n° 5) ; jalon 2 au sommet |
| 4 · Le Haut-Bois | L'arbre géant : quatre champignons-étagères en spirale (tous les 3 de haut), la couronne à 24 et le souvenir n° 2 ; deux Ronceurs sur le plateau ; coques géantes, second défi (n° 6) |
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

## Le monde qui réagit (20/11/2026)

Retour : « le niveau fait très vide et pas fun ». Principe retenu (jeux de plateforme 3D du genre) : de quoi jouer
toutes les 5 à 10 secondes le long du chemin, des récompenses visibles qui dessinent les sauts, des secrets en
périphérie. Tout est original ; les mouvements de Brin ne changent pas.

| Mécanique | Règle (simulation pure, `Interactive.ts`, `Living.ts`) |
| --- | --- |
| Cosse (fragile) | Solide tant qu'intacte. Cassée par la frappe, en retombant dessus (petit rebond), par l'attaque plongeante (dessus ou à moins de 1,4) ou le plongeon ; ses éclats jaillissent (0,45 s de vol) puis se ramassent ; plus de collision ensuite |
| Coque (dure) | Solide, on monte dessus (marches de 1 à 2,6) ; seules la frappe, l'attaque plongeante et le plongeon la cassent |
| Cosse dorée | Cache un souvenir |
| Buisson | Traversable ; frappé (ou secoué d'une attaque plongeante) il frissonne et lâche parfois un éclat (baies orange = il en cache un), une seule fois |
| Défi | Toucher ou frapper la fleur-interrupteur fait éclore un parcours d'éclats de rosée (bleu-vert, hors compte des éclats) pour 12 ou 14 s ; tout ramasser fait sortir un souvenir de la fleur ; raté, la rosée s'évanouit et la fleur se rouvre 1,2 s plus tard. Minuteur (anneau, secondes, rosée ramassée) en haut de l'écran pendant le défi |
| Nénuphar | S'enfonce de 0,3 sous le poids de Brin (0,42 c/s) puis remonte (0,55 c/s) ; jamais jusqu'à noyer |
| Tronc flottant | Navette de la rive ouest à la rive est du Gué (23 cases en 8 s, 2,5 s d'arrêt à chaque rive) ; il porte Brin (le déplacement passe par les collisions) et pousse ce qui est sur son chemin |
| Radeau | Le courant de la cascade le soulève du bassin jusqu'au sommet de la falaise (9) en 5 s : un troisième chemin vers le Haut-Bois |
| Palier | Une feuille de vie rendue tous les 50 éclats |

Placements (`ForestPlay.ts`, appelé par `buildForest()`) : tout reste dans la bande du chemin (|z| < 4,5) ou dans les
abords que le décor garde libres. Clairière : 4 buissons, 2 cosses, 2 coques en marches (cercle d'éclats au-dessus),
une cosse sur le rocher bonus, défi n° 1 (slalom de 9 rosées, 12 s). Gué : tronc flottant (ligne d'éclats au-dessus du
courant), cosse au bout du tronc tombé. Cascade : cosse, buisson, cosse dorée et son cercle, cercle autour du souvenir
de la grotte, radeau. Haut-Bois : 3 cosses, 4 buissons, 3 coques géantes en escalier au pied de l'arbre, champignon et
défi n° 2 (8 rosées dont deux au-dessus du champignon, 14 s). Grand Plané : cosse sur l'îlot, cercle autour du souvenir
de l'îlot, chaîne de 5 nénuphars de l'îlot à l'île (pour qui ne plane pas). Source : 2 cosses, 1 coque, 3 buissons.

Les six souvenirs : n° 1 grotte derrière la chute (corniche le long de la paroi) ; n° 2 couronne de l'arbre géant ;
n° 3 îlot à l'écart du lac (rebond sur le champignon de l'îlot, plané) ; n° 4 prix du défi de la Clairière (28 ; 1,5) ;
n° 5 cosse dorée derrière le champignon géant (73,4 ; -12,6) ; n° 6 prix du défi du Haut-Bois (110,5 ; 2,6).

Rendu (TSL, WebGPU ; une instance par objet, un appel de dessin par sorte, aucune allocation par image) :
`PickupView.ts` (éclats ambrés vernis qui scintillent, rosée irisée qui éclôt de proche en proche et tremble les 3
dernières secondes, souvenirs irisés et leur halo ; jaillissement en arc hors des cachettes, prix qui sort de la fleur
en tourbillonnant), `PlayView.ts` et `PlayKit.ts` (cosses côtelées, coques craquelées, cosse dorée ; écrasement puis
éclatement en débris qui rebondissent et poussière ; buissons qui frissonnent et perdent des feuilles ; fleur qui
s'ouvre pendant le défi ; nénuphar qui plonge et penche vers Brin ; tronc et radeau en écorce procédurale, attachée à
l'objet, qui tanguent). Le terrain fixe ignore les boîtes vivantes (`Solid.live`) ; l'eau ne voit pas le tronc ni le
radeau. Écran de fin : temps, éclats, souvenirs, défis réussis, cachettes ouvertes.

Vérifié par un joueur-test avec la vraie simulation et les vrais réglages (`tests/echo2/forest-play.test.ts`) : cosse
(on bute, frappe, éclats en vol puis ramassés, on la traverse), retombée et attaque plongeante, coque (on s'y tient ;
l'attaque plongeante la casse), plongeon, buisson (une seule fois), les deux défis réussis à temps (marge > 2 s pour le
premier) et un défi raté puis relancé, chacun des six souvenirs, tronc qui porte Brin d'une rive à l'autre et qui le
pousse sans jamais le traverser, nénuphar, radeau, palier de vie, jamais plus de 10 cases sans rien à faire, aucun
objet dans une boîte fixe (décor compris) ni sur une navette pendant tout son cycle.
Traversée d'objets fins : aucune possible avec les réglages du jeu (par pas de 1/120 s, au plus 0,12 case à
l'horizontale en plongeon et 0,31 à la verticale au rebond d'un champignon après une attaque plongeante ; les boîtes
les plus fines font 0,22 de large et 0,45 de haut, Brin 0,7 × 1,4 : il les chevauche toujours au moins un pas) :
`Collide.ts` inchangé.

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
  Vignettage léger ; tons « Neutral » (Khronos PBR Neutral, comparé à ACES et AgX : verts francs, couleurs des
  matières gardées, ciel HDR doux ; `?tons=aces|agx` pour comparer) ; SMAA en dernier, sur l'image sRGB.
- Matières : triplanaire PBR (`Pbr.ts`) et détail (`Detail.ts`), vent de la végétation (`Nature.ts`), ciel de secours
  (`Sky.ts`), herbe (`Grass.ts`) qui **se couche au passage de Brin**.
- Eau (`WaterMaterials.ts`, `Water.ts`) : une seule surface pour tout le niveau (plus de jonction entre étendues), une
  carte de l'eau (rivage, courant, force des vagues) ; reflet physique du ciel HDR et du soleil, **réfraction du fond**
  et absorption selon l'épaisseur d'eau réelle (profondeur de la scène), courant à deux phases, écume des rives.
  Cascade : filets qui accélèrent, lèvre blanche, mousse, bords déchirés ; bruine et brume au pied.
- Particules (`Sprites.ts`) : sprites instanciés (WebGPU ne dessine les points qu'à 1 pixel) pour la poussière, les
  étincelles, les lucioles, le pollen et la bruine.

- Ombres du soleil en cascade (`Shadows.ts`, `CSMShadowNode`, fondu entre cascades) : moyenne 3 × 1024 (70 cases),
  haute 3 × 2048 (110), ultra 4 × 2048 (160), basse sans ombre. Le soleil est fixe, derrière le joueur et à sa gauche
  (`SUN_DIRECTION`, ciel HDR tourné pour s'y accorder) : Brin, vu de dos, n'est plus à contre-jour, son ombre part
  devant lui, et les ombres ne tournent plus avec la caméra.
- Ressources (`Assets.ts`) : un chargeur glTF commun (meshopt + KTX2/Basis), cache par adresse, compteur de références
  et libération. `node tools/compress_assets.mjs` produit les versions compressées (`*.opt.glb`, `*.ktx2`, liste
  `assets/echo2/compressed.json`, transcodeur dans `assets/echo2/basis/`) ; le jeu les prend si elles existent. Disque
  45,4 → 31,8 Mo ; textures PBR en mémoire GPU 96 → 24 Mo (format compressé du GPU au lieu de RGBA).
- L'eau réagit à Brin (`Splash.ts`) : gerbe de gouttes et trois anneaux d'écume quand il tombe à l'eau, petites rides
  sous ses pas dans l'eau peu profonde et sur les nénuphars.
- Tremblement de caméra aux impacts (grande chute, attaque plongeante, coup reçu), amorti ; option « Tremblement de la
  caméra » (Affichage), coupé si le système demande moins d'animations.
- Boucle d'image sans allocation : caméra, IK, appuis des pieds, poses, reflet du plané, feuille, effets, ambiance,
  boucle de jeu (`Salle.ts`).

Mesuré (MacBook, onglet Chrome, départ du niveau, 8 s) : haute 107 i/s (1 % bas 47-59), ultra 60 i/s (1 % bas 28) ;
avant ce lot, 110-117 et 62. Les cascades ajoutent environ 160 appels de dessin (décor plus riche en parallèle).

## Décor dense et collisions du décor (20/11/2026)

- Forêt en étages semée par `Woodland.ts` (sans Three.js, déterministe) : bosquets de feuillus, sapins, bouleaux et
  arbres morts qui encadrent les zones de jeu (jamais à moins de 7 cases du chemin), jeunes arbres, arbustes, orties,
  fougères, herbes, fleurs en taches, litière, brindilles, branches, champignons en grappes, galets, rochers, souches,
  troncs couchés ; berges garnies (blocs, roseaux, racines, galets, lisière d'herbes) ; falaises habillées (lierre,
  mousse qui pend, racines, touffes, pans de roche) ; collines boisées à l'horizon.
- Tout ce qui est solide a sa boîte de collision invisible : troncs (largeur du fût, jusque dans la couronne), rochers,
  blocs et pans de roche (empreinte réelle de la pièce Poly Haven, table `PropShapeTable.ts`), souches, troncs couchés,
  panneau, lanternes, piliers de l'arche, vasque. Rien de solide sur le chemin, aux abords des montées et des
  plateformes, ni sur les patrouilles. Vérifié par `tests/echo2/forest-decor.test.ts`.
- Rendu : arbres en vraies branches (cartes de feuilles sans cœur, branches d'aiguilles en verticilles), feuilles
  translucides face au soleil, alpha conservé au loin, vent ; forêt lointaine en imposteurs ; papillons, libellules,
  oiseaux et feuilles qui tombent animés sur le GPU (`Wildlife.ts`). Terrain : coins arrondis fixes (le dessus épouse
  la boîte), flancs qui ne débordent plus, pierres de gué en galets moussus, tronc tombé en écorce PBR.

## Charte des matières (21/11/2026)

Brin et les objets de jeu au niveau du décor numérisé : charte `matieres.md` (densité de texels, familles, vernis,
velours, translucidité, transmission en ultra, lisibilité). Brin : matières par zone de sa palette (peau à diffusion,
cheveux anisotropes, feutre et toile veloutés, cuir, bottes d'écorce, œil verni), feuilles nervurées translucides,
normales lissées par angle (`BrinLook.ts`). Cosses fibreuses cirées, coques craquelées, cosse dorée à la feuille d'or,
buissons en cartes de feuilles, baies et pétales translucides, nénuphar nervuré (`PlayLook.ts`, formes lisses dans
`PlayKit.ts`) ; éclats en cristal biseauté, rosée en gouttes, souvenirs en orbes de verre au cœur lumineux
(`PickupView.ts`) ; lanternes de papier éclairé de l'intérieur, panneau en planches sciées, champignon-tremplin
(verrues, lamelles, pied à bulbe), peau des Ronceurs reprise en PBR (`PropLook.ts`).

## Le son (21/11/2026)

Tout l'audio sauf la musique (qui viendra se brancher sur le bus « musique » déjà prévu). Web Audio, un seul contexte
créé au premier geste du joueur ; fichiers téléchargés dès le lancement, décodés ensuite.

| Partie | Fichier |
| --- | --- |
| Moteur : bus effets / ambiance / interface / musique, compresseur doux de l'ambiance (« colle »), compresseur puis limiteur (-3 dBFS, attaque immédiate) et écrêteur doux de secours (jamais au-delà de 0,99), sortie mono possible, réverbération de sous-bois générée (une convolution, envoi selon la zone), voix réutilisées (HRTF, filtre de l'air), polyphonie et priorités, esquive de l'ambiance sous les sons importants (plus profonde sous la pluie), pause ; onglet caché : fondu puis contexte suspendu, retour en fondu ; contexte interrompu (veille, appel) relancé seul ; fenêtre inactive : son gardé ou coupé (option) | `AudioEngine.ts`, `AudioGraph.ts` |
| Banque : 67 sons, 168 prises, bus, volume, variations de hauteur et de volume, polyphonie, priorité, portée | `SoundBank.ts` |
| Règles pures : surface sous les pieds, prises sans répétition, attribution des voix, gamme des éclats enchaînés, tic des défis, distance, air, occlusion, plafond, zones | `SoundRules.ts` |
| Événements → sons (un par `SimEvent`), pas sur la vraie foulée (compteur de pieds posés de `FootLock.ts`), Ronceurs, nénuphars, tronc et radeau, minuteur | `Cues.ts` |
| Paysage sonore : rivière du Gué et ruisseau du plateau (sources étendues : point le plus proche), rideau de la cascade, lac, Source, lucioles, perchoirs d'oiseaux | `Soundscape.ts` |
| Le jeu : écoute sur la caméra (avancée d'un tiers vers Brin), ambiance en couches (vent en rafales, insectes, oiseaux, eau, Source), mélange par zone, souffle du plané | `GameAudio.ts` |
| Météo (lit l'état partagé `weather` de `Weather.ts`) : pluie sur les feuilles (au-dessus, mate sous les grands arbres), sur le sol à découvert, sur l'eau (rivières, lac) et sur le rocher le plus proche ; vent qui se lève avec les nuages et forcit à l'arrivée de l'averse ; oiseaux et insectes qui se taisent, oiseaux qui chantent plus à l'éclaircie ; gouttes des branches après l'averse (et du plafond de la grotte) ; tonnerre lointain rare pendant les fortes averses, ou après chaque éclair, retardé de 3 s par km ; pas mouillés selon la surface, flaques toujours aux mêmes endroits (`puddleAt`, utilisable par le rendu) | `WeatherSound.ts`, `GameAudio.ts`, `Cues.ts` |
| Options : onglet « Audio » (volumes général, effets, ambiance, musique, interface ; mono ; tout couper ; son quand la fenêtre n'est pas active), gardé dans `echo2.commandes` | `AudioSettings.ts`, `MenuFields.ts`, `ControlsMenu.ts` |

Sons : `wwwroot/assets/echo2/audio/` (Opus et AAC de repli, 6,1 Mo en tout, dont 1,7 Mo pour la météo), fabriqués par
`node tools/echo2_audio.ts` (sortie identique d'une fois à l'autre) ; pas, coups et chocs de bois : enregistrements
CC0 de Kenney retouchés ; tout le reste synthétisé (originaux). Détail : `SOURCE.md`. Tests :
`tests/echo2/audio.test.ts`. Mesuré dans Chrome : 109 → 103 i/s au départ du niveau, crête de sortie ≤ 0,63 ; sous
forte averse, tonnerres proches répétés, au pied de la cascade en courant : crête ≤ 0,56, limiteur jamais sollicité.

## Météo et ciel vivants (21/11/2026)

Cycle beau temps → ciel qui se couvre → averse → éclaircie (`Weather.ts`, logique pure testée : `tests/echo2/weather.test.ts`) ;
départ par beau temps, première averse vers 75 s, puis toutes les 2 à 3 minutes. Option « Météo » (Affichage) :
automatique, toujours beau, pluie ; `?meteo=auto|beau|pluie` pour les essais. État partagé `weather` (`rain`,
`wetness`, `overcast`, `puddles`, `lightning`, `lightningDistance`), lu par le son. La simulation n'en dépend pas.

| Partie | Fichier |
| --- | --- |
| Ciel couvert : soleil voilé, ambiance et fond plus bas, brume plus grise et plus dense ; éclairs pendant les fortes averses (éclat bref, compteur pour le tonnerre) | `WeatherView.ts` |
| Nuages qui défilent au-dessus du ciel HDR (bruit fractal raccordable généré, liseré argenté, voile gris par temps couvert) ; ombres des nuages qui glissent au sol, via le nœud de couleur du soleil (`light.colorNode`) | `Clouds.ts` |
| Carte de hauteur de la pluie : vue orthogonale de dessus des obstacles (calque `RAIN_MAP`), cible flottante au plus proche, volume qui suit la caméra calé sur les texels, redessinée toutes les 2 à 6 images selon le préréglage, recopiée dans un tampon (hors limite de textures) | `RainMap.ts`, `Wetness.ts` |
| Pluie GPU : `compute()` sur `instancedArray`, volume torique devant la caméra, arrêt sur le sol, les branches, les champignons, Brin, l'eau ; réapparition au-dessus de l'obstacle ; traits face caméra étirés par la vitesse ; éclaboussure en couronne au vrai point d'impact ; calque `RAIN` (hors GTAO) ; 2 500 / 5 000 / 9 000 / 14 000 gouttes | `Rain.ts` |
| Surfaces mouillées : couleur assombrie et rugosité baissée selon l'humidité, dessus plus mouillés, abri sous les couronnes (lu dans la carte) ; terrain, rochers, écorce, feuillages, planches, objets Poly Haven, Brin | `Wetness.ts` (`wetSurface`), `Pbr.ts`, `Terrain.ts`, `Nature.ts`, `Props.ts`, `BrinLook.ts` |
| Flaques de la sente : rondes, aux cellules où le son entend une flaque (`puddleAt` de `WeatherSound.ts`, même hachage), eau lisse, reflet du ciel (Fresnel), rides | `Wetness.ts` (`puddleMask`), `Pbr.ts` |
| Rides de pluie procédurales (trois grilles d'anneaux, densité selon la pluie) sur l'eau et dans les flaques | `Wetness.ts` (`rainRipples`), `WaterMaterials.ts` |
| Forêt lointaine en imposteurs octaédriques : un vrai feuillu et un vrai sapin cuits sous 8 × 8 directions (albédo + normales, cible MRT), une carte par arbre qui mélange les 4 vues voisines, éclairée par le soleil ; les anciennes silhouettes servent jusqu'à la cuisson | `Impostors.ts` |

Mesures (MacBook, Chrome, départ du niveau, onglet visible ; machine partagée avec d'autres agents, mesures bruitées) :
avant ce lot 94-111 i/s en haute par beau temps. Après, dans une copie isolée du dépôt : haute 93-96 par beau temps,
94-95 sous la pluie (carte de hauteur et calcul des gouttes : ~2 i/s). Dans le dépôt commun (avec le lot image en
cours) : haute 98-103 par beau temps, 83-96 sous la pluie selon les passages ; ultra 60-98 par beau temps, 50-96 sous
la pluie.

## Reste à faire

- Validation manette en main ; durée réelle et difficulté à mesurer.
- Musique (étape 7) ; écoute des sons au casque et réglage fin du mélange ; Ronceurs à doter de leur propre réaction (aujourd'hui : patrouille simple).
- Cartes de feuilles aussi pour les sapins ; Brin qui s'estompe quand la caméra se colle à lui.
