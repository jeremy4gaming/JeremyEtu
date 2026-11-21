// Catalogue des ressources d'Echo v2 : textures PBR, ciels HDR et modèles, par famille et par quartier du royaume,
// avec leurs paliers de qualité (4K / 2K / 1K) et les adresses des fichiers. Données pures (aucun Three.js) : le jeu
// (Assets.ts, Pbr.ts, Props.ts, Sky.ts) et l'outil de construction (`tools/echo2_assets.ts`) lisent la même liste.
// Toutes les sources sont CC0 (Poly Haven) ou générées par nos outils ; détail et licences : docs/echo/ressources.md.
//
// Disposition des fichiers (depuis la racine du site) :
//   assets/echo2/lib/tex/<id>/<palier>/{diff,nor,rough}.ktx2   (+ .jpg en 1k : repli sans transcodeur)
//   assets/echo2/lib/sky/<id>_<palier>.hdr
//   assets/echo2/lib/models/<id>/lod<n>.glb                     (géométrie seule, meshopt, commune aux paliers)
//   assets/echo2/lib/models/<id>/<palier>/<texture>.ktx2        (+ .jpg en 1k)
//   assets/echo2/lib/manifest-<palier>.json (versionné) et local-<palier>.json (fichiers lourds non versionnés)

export type Tier = '1k' | '2k' | '4k';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/** Quartiers du royaume (docs/echo/royaume-sources.md) ; `foret` : le Bois des Sources actuel. */
export type District = 'foret' | 'gorge' | 'canopee' | 'lac' | 'ruines' | 'prairie' | 'montagne' | 'grottes';

export type TextureFamily =
    | 'sol-forestier'
    | 'mousse-herbe'
    | 'terre-boue'
    | 'sable'
    | 'galets'
    | 'falaise'
    | 'roche-moussue'
    | 'ecorce'
    | 'pierre-taillee'
    | 'bois'
    | 'feuilles-mortes'
    | 'neige';

export interface TextureAsset {
    readonly id: string;
    readonly family: TextureFamily;
    readonly districts: readonly District[];
    /** Côté d'une répétition de la texture, en mètres (cases), pour garder ~512 à 2048 texels par mètre. */
    readonly meters: number;
    /** Utilisée par le niveau actuel : son 2K est versionné (le 4K ne l'est jamais). */
    readonly core?: boolean;
    readonly note: string;
}

const T = (
    id: string,
    family: TextureFamily,
    districts: readonly District[],
    note: string,
    meters = 2,
    core = false
): TextureAsset => (core ? { id, family, districts, meters, core, note } : { id, family, districts, meters, note });

/** Textures PBR (Poly Haven, CC0) : couleur (sRGB), normales OpenGL, rugosité. */
export const TEXTURES: readonly TextureAsset[] = [
    // Sols forestiers
    T(
        'forest_ground_04',
        'sol-forestier',
        ['foret', 'canopee', 'gorge'],
        'terre forestière et cailloux (sente)',
        2,
        true
    ),
    T('forrest_ground_01', 'sol-forestier', ['foret', 'canopee'], 'litière : feuilles, brindilles, herbe'),
    T('forest_leaves_02', 'sol-forestier', ['foret', 'canopee', 'grottes'], 'sol moussu, brindilles et feuilles'),
    T('brown_mud_leaves_01', 'sol-forestier', ['foret', 'gorge', 'lac'], 'boue, mousse et feuilles orangées'),
    T('forrest_ground_03', 'sol-forestier', ['montagne', 'canopee'], 'aiguilles de pin sur terre'),
    T('dirt_floor', 'sol-forestier', ['foret', 'ruines', 'canopee'], 'terre battue du sous-bois'),
    T('roots', 'sol-forestier', ['canopee', 'foret'], 'racines apparentes'),
    // Mousse, herbe
    T('leafy_grass', 'mousse-herbe', ['foret', 'prairie', 'canopee'], 'herbe et feuilles (dessus du terrain)', 2, true),
    T('sparse_grass', 'mousse-herbe', ['prairie', 'montagne'], 'herbe clairsemée et racines'),
    T('grass_path_2', 'mousse-herbe', ['prairie', 'ruines'], 'chemin herbeux caillouteux'),
    // Terre, boue
    T('brown_mud_rocks_01', 'terre-boue', ['foret', 'gorge', 'lac'], 'boue mouillée, cailloux, mousse', 2, true),
    T('mud_forest', 'terre-boue', ['foret', 'lac'], 'boue forestière et feuilles'),
    T('brown_mud_02', 'terre-boue', ['lac', 'gorge'], 'boue mouillée des berges'),
    T('dirt', 'terre-boue', ['prairie', 'ruines'], 'terre nue'),
    // Sable
    T('coast_sand_01', 'sable', ['lac'], 'plage de sable'),
    T('damp_sand', 'sable', ['lac', 'gorge'], 'sable mouillé grossier'),
    // Galets
    T('ganges_river_pebbles', 'galets', ['lac', 'gorge'], 'galets de rivière'),
    T('dry_river_pebbles', 'galets', ['gorge', 'montagne'], 'lit de rivière à sec'),
    T('river_small_rocks', 'galets', ['gorge', 'lac'], 'petits cailloux de rivière'),
    // Roches de falaise
    T('cliff_side', 'falaise', ['foret', 'gorge', 'montagne'], 'falaise stratifiée', 3, true),
    T('rock_face_03', 'falaise', ['montagne', 'gorge'], 'paroi rocheuse érodée', 3),
    T('dry_riverbed_rock', 'falaise', ['gorge'], 'roche polie par l’eau', 3),
    T('rock_boulder_dry', 'falaise', ['montagne', 'prairie'], 'bloc de roche sèche', 2),
    T('dark_rock', 'falaise', ['grottes', 'montagne'], 'roche sombre feuilletée', 3),
    T('tiger_rock', 'falaise', ['grottes'], 'roche de grotte veinée', 3),
    // Roche moussue
    T('mossy_rock', 'roche-moussue', ['foret', 'gorge', 'canopee'], 'roche moussue et lichen', 2, true),
    T('lichen_rock', 'roche-moussue', ['montagne', 'ruines'], 'roche à lichens', 2),
    T('rock_pitted_mossy', 'roche-moussue', ['gorge', 'lac'], 'bloc piqueté moussu', 2),
    T('coast_sand_rocks_02', 'roche-moussue', ['lac', 'prairie'], 'rocher herbeux de rivage', 3),
    // Écorces
    T('bark_brown_02', 'ecorce', ['foret', 'canopee'], 'écorce brune sillonnée', 2, true),
    T('bark_brown_01', 'ecorce', ['foret', 'canopee'], 'écorce brune noueuse'),
    T('bark_willow_02', 'ecorce', ['lac', 'gorge'], 'écorce de saule fissurée'),
    T('pine_bark', 'ecorce', ['montagne'], 'écorce de pin'),
    T('tree_bark_03', 'ecorce', ['canopee', 'foret'], 'écorce moussue (arbre géant)'),
    T('sakura_bark', 'ecorce', ['prairie', 'ruines'], 'écorce lisse à lenticelles'),
    // Pierres taillées et ruinées
    T('stone_brick_wall_001', 'pierre-taillee', ['ruines'], 'appareil de pierre (rempart)'),
    T('medieval_blocks_03', 'pierre-taillee', ['ruines'], 'grands blocs anciens'),
    T('castle_brick_broken_06', 'pierre-taillee', ['ruines', 'grottes'], 'maçonnerie disjointe, lacunes'),
    T('mossy_cobblestone', 'pierre-taillee', ['ruines', 'canopee'], 'pavés moussus'),
    T('stone_tiles_02', 'pierre-taillee', ['ruines'], 'dallage d’ardoise'),
    T('white_sandstone_blocks_02', 'pierre-taillee', ['ruines', 'montagne'], 'blocs de grès abîmés'),
    // Bois
    T('weathered_planks', 'bois', ['canopee', 'lac'], 'planches de ponton usées'),
    T('wooden_rough_planks', 'bois', ['canopee'], 'rondins et planches moussus (village perché)'),
    T('wood_trunk_wall', 'bois', ['canopee'], 'mur de rondins'),
    T('rough_wood', 'bois', ['canopee', 'lac', 'ruines'], 'bois brut patiné'),
    // Feuilles mortes
    T('forest_leaves_03', 'feuilles-mortes', ['foret', 'prairie'], 'feuilles d’automne sèches'),
    T('dry_decay_leaves', 'feuilles-mortes', ['foret', 'ruines'], 'feuilles décomposées et brindilles'),
    // Neige
    T('snow_02', 'neige', ['montagne'], 'neige fraîche poudreuse'),
    T('snow_01', 'neige', ['montagne'], 'neige piétinée'),
];

export type SkyMood = 'matin' | 'midi' | 'couvert' | 'crepuscule' | 'nuit' | 'neige';

export interface SkyAsset {
    readonly id: string;
    readonly mood: SkyMood;
    readonly districts: readonly District[];
    /** Utilisé par le niveau actuel : son 2K est versionné. */
    readonly core?: boolean;
    readonly note: string;
}

/** Ciels HDR « pure sky » (Poly Haven, CC0) : fond et éclairage d'ambiance (IBL). */
export const SKIES: readonly SkyAsset[] = [
    {
        id: 'kloofendal_48d_partly_cloudy_puresky',
        mood: 'midi',
        districts: ['foret', 'prairie', 'lac'],
        core: true,
        note: 'midi, cumulus épars (ciel du niveau)',
    },
    {
        id: 'kloofendal_misty_morning_puresky',
        mood: 'matin',
        districts: ['foret', 'gorge', 'canopee'],
        note: 'matin brumeux, lumière douce',
    },
    { id: 'qwantani_morning_puresky', mood: 'matin', districts: ['prairie', 'lac'], note: 'matin clair' },
    {
        id: 'kloofendal_overcast_puresky',
        mood: 'couvert',
        districts: ['foret', 'gorge', 'ruines'],
        note: 'couvert, pluie',
    },
    {
        id: 'qwantani_dusk_2_puresky',
        mood: 'crepuscule',
        districts: ['lac', 'ruines', 'prairie'],
        note: 'crépuscule doré',
    },
    {
        id: 'belfast_sunset_puresky',
        mood: 'crepuscule',
        districts: ['montagne', 'ruines'],
        note: 'coucher de soleil nuageux',
    },
    { id: 'qwantani_night_puresky', mood: 'nuit', districts: ['grottes', 'lac'], note: 'nuit étoilée' },
    { id: 'snow_field_puresky', mood: 'neige', districts: ['montagne'], note: 'ciel blanc de neige' },
];

export type ModelFamily =
    | 'arbre'
    | 'souche-tronc'
    | 'racine'
    | 'rocher'
    | 'falaise'
    | 'plante'
    | 'fleur'
    | 'couvre-sol'
    | 'ruine'
    | 'village';

export interface ModelAsset {
    readonly id: string;
    readonly family: ModelFamily;
    readonly districts: readonly District[];
    /** Triangles de la source. */
    readonly tris: number;
    /** Plafond de triangles de chaque niveau de détail (LOD0 = ultra de près). */
    readonly lods: readonly number[];
    /** Feuillage en cartes (transparence) : les LOD éclaircissent les cartes au lieu de les déformer. */
    readonly foliage?: boolean;
    /** Généré par nos outils (pas de téléchargement). */
    readonly generated?: boolean;
    readonly core?: boolean;
    readonly note: string;
}

const M = (
    id: string,
    family: ModelFamily,
    districts: readonly District[],
    tris: number,
    note: string,
    extra: Partial<Pick<ModelAsset, 'foliage' | 'generated' | 'core' | 'lods'>> = {}
): ModelAsset => ({ id, family, districts, tris, lods: extra.lods ?? defaultLods(tris), note, ...extra });

/** LOD0 : la source jusqu'à 150 000 triangles ; LOD1 : un quart (≤ 30 000) ; LOD2 : ≤ 4 000 (au loin). */
export function defaultLods(tris: number): number[] {
    const lod0 = Math.min(tris, 150_000);
    return [lod0, Math.min(Math.round(lod0 / 4), 30_000), Math.min(Math.round(lod0 / 16), 4_000)];
}

/** Modèles numérisés (Poly Haven, CC0) et pièces générées (`tools/echo2_ruins.ts`). */
export const MODELS: readonly ModelAsset[] = [
    // Utilisés par le niveau actuel (Props.ts, PropShapes.ts)
    M('rock_moss_set_01', 'rocher', ['foret', 'gorge'], 63_127, 'rochers moussus (lot)', { core: true }),
    M('rock_moss_set_02', 'rocher', ['foret', 'gorge'], 57_647, 'rochers moussus (lot)', { core: true }),
    M('rock_07', 'rocher', ['foret', 'montagne'], 27_830, 'bloc anguleux', { core: true }),
    M('rock_face_01', 'falaise', ['foret', 'gorge'], 20_174, 'pan de roche', { core: true }),
    M('fern_02', 'plante', ['foret', 'gorge', 'canopee'], 6_232, 'fougère', { core: true, foliage: true }),
    M('shrub_03', 'plante', ['foret', 'prairie'], 16_955, 'arbuste', { core: true, foliage: true }),
    M('nettle_plant', 'plante', ['foret', 'ruines'], 46_195, 'orties', { core: true, foliage: true }),
    M('weed_plant_02', 'plante', ['foret', 'prairie'], 17_062, 'herbes folles', { core: true, foliage: true }),
    M('shrub_sorrel_01', 'fleur', ['foret', 'prairie'], 3_319, 'oseille en fleurs', { core: true, foliage: true }),
    M('dry_branches_medium_01', 'couvre-sol', ['foret', 'canopee'], 16_803, 'branches mortes', { core: true }),
    // Bibliothèque du royaume
    M('jacaranda_tree', 'arbre', ['prairie', 'ruines', 'lac'], 312_356, 'arbre en fleurs mauves', { foliage: true }),
    M('island_tree_02', 'arbre', ['lac', 'prairie'], 1_762_064, 'arbre isolé à large couronne', { foliage: true }),
    M('fir_sapling', 'arbre', ['montagne', 'canopee'], 433_021, 'jeune sapin', { foliage: true }),
    M('pine_sapling_small', 'arbre', ['montagne'], 398_144, 'petit pin', { foliage: true }),
    M('tree_stump_02', 'souche-tronc', ['foret', 'canopee'], 62_345, 'souche'),
    M('dead_tree_trunk_02', 'souche-tronc', ['foret', 'gorge', 'lac'], 155_864, 'tronc mort couché'),
    M('root_cluster_01', 'racine', ['canopee', 'foret'], 225_261, 'touffe de racines'),
    M('pine_roots', 'racine', ['montagne', 'canopee'], 162_693, 'racines de pin'),
    M('boulder_01', 'rocher', ['prairie', 'montagne', 'gorge'], 123_976, 'gros bloc erratique'),
    M('rock_09', 'rocher', ['gorge', 'lac'], 23_280, 'rocher arrondi'),
    M('stone_01', 'rocher', ['prairie', 'ruines'], 71_916, 'pierre posée'),
    M('namaqualand_boulder_02', 'rocher', ['montagne', 'prairie'], 183_681, 'bloc de granite'),
    M('rock_face_02', 'falaise', ['gorge', 'montagne'], 29_566, 'pan de roche'),
    M('namaqualand_cliff_02', 'falaise', ['montagne', 'gorge'], 363_896, 'falaise'),
    M('mountainside', 'falaise', ['montagne'], 287_755, 'versant rocheux'),
    M('shrub_01', 'fleur', ['prairie'], 282_224, 'arbuste fleuri', { foliage: true }),
    M('shrub_02', 'plante', ['prairie', 'foret'], 52_317, 'arbuste', { foliage: true }),
    M('dandelion_01', 'fleur', ['prairie'], 64_099, 'pissenlits', { foliage: true }),
    M('periwinkle_plant', 'fleur', ['prairie', 'ruines'], 67_388, 'pervenche', { foliage: true }),
    M('flower_gazania', 'fleur', ['prairie'], 25_819, 'gazanias', { foliage: true }),
    M('flower_empodium', 'fleur', ['prairie'], 5_820, 'fleurs jaunes', { foliage: true }),
    M('moss_01', 'couvre-sol', ['foret', 'grottes', 'canopee'], 246_170, 'coussin de mousse', { foliage: true }),
    M('bark_debris_01', 'couvre-sol', ['foret', 'canopee'], 362_632, 'débris d’écorce'),
    M('modular_wooden_pier', 'village', ['lac', 'canopee'], 84_780, 'ponton modulaire (ponts, passerelles)'),
    M('wooden_barrels_01', 'village', ['canopee', 'lac'], 33_142, 'tonneaux'),
    M('wooden_crate_01', 'village', ['canopee'], 6_576, 'caisse'),
    M('wooden_bucket_01', 'village', ['canopee', 'lac'], 5_116, 'seau'),
    // Ruines générées (pierres taillées : stone_brick_wall_001, medieval_blocks_03 ; tools/echo2_ruins.ts)
    M('ruin_column', 'ruine', ['ruines'], 20_544, 'colonne brisée cannelée', { generated: true }),
    M('ruin_wall', 'ruine', ['ruines', 'grottes'], 28_320, 'pan de mur au sommet écroulé', { generated: true }),
    M('ruin_arch', 'ruine', ['ruines'], 19_248, 'arche de pierre', { generated: true }),
    M('ruin_steps', 'ruine', ['ruines', 'montagne'], 8_588, 'marches usées', { generated: true }),
];

// ---------------------------------------------------------------------------------------------------------------
// Paliers

/** Paliers du plus fin au plus grossier. */
export const TIERS: readonly Tier[] = ['4k', '2k', '1k'];

/**
 * Palier de textures d'un préréglage : ultra 4K ; haute 4K si l'appareil a au moins 8 Go (ou ne le dit pas, cas des
 * ordinateurs hors Chrome), sinon 2K ; moyenne 2K ; basse 1K.
 */
export function tierFor(quality: Quality, deviceMemoryGb?: number): Tier {
    if (quality === 'ultra') return '4k';
    if (quality === 'high') return deviceMemoryGb === undefined || deviceMemoryGb >= 8 ? '4k' : '2k';
    return quality === 'medium' ? '2k' : '1k';
}

/** Le palier demandé puis les plus grossiers (repli si un fichier manque). */
export function tierChain(tier: Tier): Tier[] {
    return TIERS.slice(TIERS.indexOf(tier));
}

/** Mémoire GPU visée pour les textures du monde chargées à la fois (Mo), par palier. */
export const GPU_BUDGET_MB: Readonly<Record<Tier, number>> = { '4k': 1400, '2k': 420, '1k': 120 };

/**
 * Niveau de détail d'un modèle selon la distance (cases) et le préréglage : ultra garde le LOD0 jusqu'à 45 cases,
 * basse passe au LOD1 dès 8 cases.
 */
export function lodFor(distance: number, quality: Quality, lodCount = 3): number {
    const near = { ultra: 45, high: 30, medium: 20, low: 8 }[quality];
    const lod = distance < near ? 0 : distance < near * 2.5 ? 1 : 2;
    return Math.min(lod, lodCount - 1);
}

// ---------------------------------------------------------------------------------------------------------------
// Adresses (relatives à la racine du site)

export const LIB = 'assets/echo2/lib';
export type PbrMap = 'diff' | 'nor' | 'rough';

export function texturePath(id: string, map: PbrMap, tier: Tier, ext: 'ktx2' | 'jpg' = 'ktx2'): string {
    return `${LIB}/tex/${id}/${tier}/${map}.${ext}`;
}

export function skyPath(id: string, tier: Tier): string {
    return `${LIB}/sky/${id}_${tier}.hdr`;
}

export function modelLodPath(id: string, lod: number): string {
    return `${LIB}/models/${id}/lod${lod}.glb`;
}

/** Texture d'un modèle (`name` : nom de base sans palier, p. ex. `fern_02_diff`). */
export function modelTexturePath(id: string, name: string, tier: Tier, ext = 'ktx2'): string {
    return `${LIB}/models/${id}/${tier}/${name}.${ext}`;
}

export function manifestPaths(tier: Tier): [string, string] {
    return [`${LIB}/manifest-${tier}.json`, `${LIB}/local-${tier}.json`];
}

// ---------------------------------------------------------------------------------------------------------------
// Recherche

export function textureById(id: string): TextureAsset | undefined {
    return TEXTURES.find((t) => t.id === id);
}

export function modelById(id: string): ModelAsset | undefined {
    return MODELS.find((m) => m.id === id);
}

/** Ce que le catalogue propose pour un quartier (textures, ciels, modèles). */
export function forDistrict(district: District): {
    textures: TextureAsset[];
    skies: SkyAsset[];
    models: ModelAsset[];
} {
    const has = (a: { districts: readonly District[] }) => a.districts.includes(district);
    return { textures: TEXTURES.filter(has), skies: SKIES.filter(has), models: MODELS.filter(has) };
}

export function texturesOf(family: TextureFamily): TextureAsset[] {
    return TEXTURES.filter((t) => t.family === family);
}

export function modelsOf(family: ModelFamily): ModelAsset[] {
    return MODELS.filter((m) => m.family === family);
}
