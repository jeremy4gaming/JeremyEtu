// Le son de la météo d'Echo v2 : règles pures (aucun accès à Web Audio, testées sous Node). L'état du temps
// (`WeatherInput` : pluie et humidité de 0 à 1, que fournit le module de la météo) devient un mélange : pluie sur les
// feuilles (au-dessus de Brin, assourdie sous les grands arbres), sur le sol, sur l'eau et sur la roche ; vent qui
// forcit quand l'averse arrive ; oiseaux et insectes qui se taisent sous la pluie, oiseaux qui reprennent de plus belle
// à l'éclaircie ; gouttes qui tombent des branches après l'averse ; tonnerre lointain, rare, pendant les fortes
// averses (retardé selon la distance après l'éclair s'il y en a un) ; pas mouillés et flaques. Aucune allocation.

import { approach, roll, type Dice, type Surface } from './SoundRules.ts';

/**
 * Ce que la météo donne au son, lu à chaque image sans copie : par défaut l'état partagé `weather` de Weather.ts
 * (rain, wetness, overcast, puddles). Seuls `rain` et `wetness` sont requis ; le reste est facultatif.
 */
export interface WeatherInput {
    /** Intensité de la pluie (0 : sec, 1 : forte averse). */
    rain: number;
    /** Humidité du sol et du feuillage (monte sous la pluie, sèche lentement après) : pas mouillés, flaques, gouttes. */
    wetness: number;
    /** Ciel couvert (0 à 1) : le vent se lève quand le ciel se couvre, avant la pluie. */
    overcast?: number;
    /** Étendue des flaques (0 à 1, plus lente que l'humidité) ; à défaut, tirée de l'humidité. */
    puddles?: number;
    /** Vent propre à la météo (0 à 1), s'il en a un ; sinon le son le déduit du ciel et de l'arrivée de l'averse. */
    wind?: number;
    /** Compteur d'éclairs (augmente de 1 à chaque éclair visible) et distance de l'éclair (mètres) : le tonnerre suit. */
    lightning?: number;
    lightningDistance?: number;
}

export const createWeatherInput = (): WeatherInput => ({ rain: 0, wetness: 0 });

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};

// ——— Couvert des arbres ———

/** Arbres à feuilles (le bois mort n'en a pas) : rayon de leur couvert (cases), à l'échelle 1. */
export const CROWN_RADIUS: Readonly<Record<string, number>> = { tree: 3.6, pine: 2.6, birch: 2.8, giantTree: 11 };

/**
 * Couvert au-dessus de (x, z), de 0 (ciel ouvert) à 1 (sous un grand arbre). `crowns` : (x, z, rayon) à la suite.
 * Les couverts se cumulent comme des feuillages superposés (1 - produit des trouées).
 */
export function canopyAt(crowns: Float32Array, x: number, z: number): number {
    let open = 1;
    for (let i = 0; i < crowns.length; i += 3) {
        const r = crowns[i + 2]!;
        const dx = crowns[i]! - x;
        const dz = crowns[i + 1]! - z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        open *= 1 - 0.75 * (1 - Math.sqrt(d2) / r);
    }
    return clamp01(1 - open);
}

// ——— Mélange ———

export interface WeatherMix {
    /** Pluie, humidité et flaques lissées. */
    rain: number;
    wetness: number;
    puddles: number;
    /** Front de l'averse (0 à 1) : la pluie arrive, le vent forcit. */
    front: number;
    /** Lits de pluie : volume (0 à 1) et coupure (Hz) des feuilles et du sol ; volume sur l'eau et sur la roche. */
    leaves: number;
    leavesCutoff: number;
    ground: number;
    groundCutoff: number;
    water: number;
    rock: number;
    /** Multiplicateurs du vent (volume et ouverture), des insectes et de la cadence des oiseaux. */
    wind: number;
    windBright: number;
    insects: number;
    birds: number;
    /** Gouttes des branches par seconde. */
    drips: number;
    /** Esquive de l'ambiance sous un son important : plus profonde sous la pluie (les sons de jeu restent lisibles). */
    duck: number;
}

export const createWeatherMix = (): WeatherMix => ({
    rain: 0,
    wetness: 0,
    puddles: 0,
    front: 0,
    leaves: 0,
    leavesCutoff: 9000,
    ground: 0,
    groundCutoff: 12000,
    water: 0,
    rock: 0,
    wind: 1,
    windBright: 1,
    insects: 1,
    birds: 1,
    drips: 0,
    duck: 1,
});

/**
 * Le mélange de la météo à cette image. `canopy` : couvert au-dessus de Brin (canopyAt) ; `cave` : sous un plafond
 * (on entend la pluie dehors, assourdie, et l'eau qui suinte). Lisse la pluie et l'humidité, et mesure le front de
 * l'averse (montée de la pluie) dans `out`.
 */
export function weatherMix(w: WeatherInput, canopy: number, cave: boolean, dt: number, out: WeatherMix): WeatherMix {
    const rainIn = clamp01(w.rain);
    const before = out.rain;
    out.rain = approach(out.rain, rainIn, 1.5, dt);
    out.wetness = approach(out.wetness, clamp01(w.wetness), 1.5, dt);
    out.puddles = approach(out.puddles, clamp01(w.puddles ?? w.wetness * 0.7), 1.5, dt);
    // Le front : la pluie qui monte (0,05 par seconde, une averse qui s'installe en 20 s, suffit à le porter à 1).
    const rising = dt > 0 ? clamp01(((out.rain - before) / dt) * 20) : 0;
    out.front = approach(out.front, rising, rising > out.front ? 1.2 : 0.15, dt);
    const r = out.rain;
    const wet = out.wetness;
    const inside = cave ? 1 : 0;
    // Sous les arbres, la pluie frappe le feuillage juste au-dessus : plus fort, mais mat ; à découvert, le sol.
    out.leaves = r * (0.35 + 0.65 * canopy) * (1 - 0.75 * inside);
    out.leavesCutoff = cave ? 1200 : 9000 - 5500 * canopy;
    out.ground = r * (1 - 0.6 * canopy) * (1 - 0.8 * inside);
    out.groundCutoff = cave ? 1000 : 12000 - 4000 * canopy;
    out.water = r;
    out.rock = r * (1 - 0.5 * inside);
    // Le vent se lève avec les nuages, souffle le plus fort quand l'averse arrive, puis se calme un peu sous la pluie.
    const sky = clamp01(w.overcast ?? r);
    const extra = w.wind === undefined ? 0.3 * sky + 0.7 * out.front + 0.15 * r : 1.1 * clamp01(w.wind);
    out.wind = (1 + extra) * (1 - 0.5 * inside);
    out.windBright = 1 + 0.6 * Math.min(1, extra);
    out.insects = 1 - 0.9 * smooth(0.03, 0.35, r);
    // Les oiseaux se taisent dès la pluie fine ; à l'éclaircie (sol encore mouillé, pluie finie), ils chantent plus.
    const quiet = 1 - smooth(0.04, 0.3, r);
    const clearing = smooth(0.15, 0.7, wet) * (1 - smooth(0.02, 0.2, r));
    out.birds = quiet * (1 + 0.9 * clearing);
    // Gouttes : sous les branches pendant la pluie, et partout où il y a des feuilles après ; au plafond d'une grotte.
    out.drips = cave
        ? 0.9 * wet
        : 1.2 * r * canopy + 2.6 * smooth(0.1, 0.8, wet) * (1 - smooth(0.05, 0.4, r)) * (0.25 + 0.75 * canopy);
    out.duck = 1 + 0.7 * r;
    return out;
}

// ——— Tonnerre ———

export interface ThunderClock {
    /** Attente avant le prochain coup tiré par le son lui-même (s), délai restant d'un coup annoncé (-1 : aucun). */
    wait: number;
    pending: number;
    /** Distance (m) du coup annoncé ; dernier éclair vu (compteur de la météo). */
    distance: number;
    flashes: number;
}

export const createThunderClock = (): ThunderClock => ({ wait: 20, pending: -1, distance: 0, flashes: -1 });

/** Vitesse du son (m/s) : le grondement arrive 3 s par kilomètre après l'éclair. */
export const SOUND_SPEED = 343;

/**
 * Le tonnerre à cette image : la distance (m) d'un coup qui doit commencer maintenant, sinon -1. Si la météo montre
 * des éclairs (`lightning`), chacun est suivi de son tonnerre, retardé selon sa distance ; sinon le son en tire un,
 * rare, seulement pendant une forte averse (pluie ≥ 0,7) : toutes les 25 à 70 s en moyenne au plus fort.
 */
export function thunderStep(c: ThunderClock, w: WeatherInput, rain: number, dt: number, dice: Dice): number {
    if (w.lightning !== undefined) {
        if (c.flashes < 0) c.flashes = w.lightning;
        if (w.lightning !== c.flashes) {
            c.flashes = w.lightning;
            c.distance = Math.max(200, w.lightningDistance ?? 1500);
            c.pending = c.distance / SOUND_SPEED;
        }
    } else if (rain >= 0.7) {
        c.wait -= dt * smooth(0.7, 1, rain);
        if (c.wait <= 0) {
            c.wait = 25 + roll(dice) * 45;
            c.distance = 800 + roll(dice) * 3200;
            c.pending = 0;
        }
    }
    if (c.pending < 0) return -1;
    c.pending -= dt;
    if (c.pending > 0) return -1;
    c.pending = -1;
    return c.distance;
}

/** Volume d'un tonnerre selon sa distance (m) : de 1 tout près à 0,35 vers 4 km. */
export const thunderGain = (distance: number) => Math.min(1, Math.max(0.35, 1.15 - distance / 5000));

/**
 * Distance (cases) où placer le grondement : plus il est loin, plus l'air lui ôte d'aigus (SoundRules.airCutoff) ;
 * le moteur ne l'atténue pas (sa portée est immense), il ne fait que le situer.
 */
export const thunderPlace = (distance: number) => 30 + Math.min(110, distance / 35);

// ——— Pas mouillés et flaques ———

/** Ce que l'humidité ajoute au pas selon la surface : terre et herbe détrempées clapotent, le bois à peine. */
export const WET_SURFACE: Readonly<Record<Surface, number>> = {
    grass: 0.8,
    dirt: 1,
    stone: 0.6,
    wood: 0.4,
    water: 0,
    pad: 0.2,
};

/** Volume (relatif au pas) du clapotis mouillé ; 0 sur un sol presque sec. */
export function wetStepGain(surface: Surface, wetness: number): number {
    const w = smooth(0.08, 0.85, wetness);
    return w * WET_SURFACE[surface];
}

/** Le pas sec s'adoucit quand le sol est trempé (l'herbe ne crisse plus, la terre s'enfonce). */
export function dryStepScale(surface: Surface, wetness: number): number {
    const soft = surface === 'grass' || surface === 'dirt' ? 0.4 : 0.2;
    return 1 - soft * smooth(0.1, 0.9, wetness);
}

/** Hachage d'une case (entier, stable) dans [0, 1[. */
function cellHash(ix: number, iz: number): number {
    let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Taille (cases) d'une cellule de flaque. */
export const PUDDLE_CELL = 1.6;

/**
 * Une flaque en (x, z) ? Toujours aux mêmes endroits (cellules tirées une fois pour toutes), de plus en plus nombreuses
 * avec leur étendue (`extent` : weather.puddles) ; davantage sur la sente (terre) ; jamais sur le bois, l'eau ou un
 * nénuphar. La météo visuelle peut s'en servir pour dessiner ses flaques aux endroits que le son connaît.
 */
export function puddleAt(x: number, z: number, extent: number, surface: Surface): boolean {
    if (surface !== 'dirt' && surface !== 'grass' && surface !== 'stone') return false;
    const coverage = smooth(0.1, 0.85, extent) * (surface === 'dirt' ? 0.3 : surface === 'stone' ? 0.12 : 0.1);
    return coverage > 0 && cellHash(Math.floor(x / PUDDLE_CELL), Math.floor(z / PUDDLE_CELL)) < coverage;
}
