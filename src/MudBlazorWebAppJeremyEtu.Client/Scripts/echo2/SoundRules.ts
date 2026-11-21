// Règles pures du son d'Echo v2 (aucun accès à Web Audio, testées sous Node) : surface sous les pieds de Brin,
// prises et variations sans répétition, attribution des voix (polyphonie et priorités), échelle montante des éclats
// enchaînés, tic du minuteur des défis, atténuation par la distance et absorption de l'air, occlusion par le décor,
// zones du niveau (sous-bois, hauteurs, lac, grotte) et ce qu'elles changent au mélange.

import type { Box, Room, Solid } from './Room.ts';

// ——— Hasard reproductible ———

export interface Dice {
    seed: number;
}

/** Nombre pseudo-aléatoire dans [0, 1[ (les tests rejouent les mêmes tirages). */
export function roll(d: Dice): number {
    d.seed = (d.seed * 1664525 + 1013904223) >>> 0;
    return d.seed / 4294967296;
}

/** Une prise parmi `count`, jamais la même que la précédente (`last`, -1 : aucune). */
export function pickVariant(count: number, last: number, r: number): number {
    if (count <= 1) return 0;
    if (last < 0 || last >= count) return Math.min(count - 1, Math.floor(r * count));
    const n = Math.min(count - 2, Math.floor(r * (count - 1)));
    return n >= last ? n + 1 : n;
}

/** Écart aléatoire symétrique dans [-spread, spread]. */
export const jitter = (spread: number, r: number) => (r * 2 - 1) * spread;
export const semitonesToRate = (semitones: number) => Math.pow(2, semitones / 12);
export const dbToGain = (db: number) => Math.pow(10, db / 20);

// ——— Surfaces ———

export type Surface = 'grass' | 'dirt' | 'stone' | 'wood' | 'water' | 'pad';

export const STEP_SOUND = {
    grass: 'stepGrass',
    dirt: 'stepDirt',
    stone: 'stepStone',
    wood: 'stepWood',
    water: 'stepWater',
    pad: 'stepPad',
} as const satisfies Record<Surface, string>;

const LOOK_SURFACE: Record<string, Surface> = {
    ground: 'dirt',
    rock: 'stone',
    stone: 'stone',
    wood: 'wood',
    log: 'wood',
    branch: 'wood',
    crown: 'wood',
    drift: 'wood',
    raft: 'wood',
    husk: 'wood',
    shell: 'wood',
    pad: 'pad',
    mushroom: 'pad',
    hidden: 'stone',
};

/** La sente du Bois des Sources (comme Forest.ts) : de la terre, pas de l'herbe. */
export const onPath = (x: number, z: number) => Math.abs(z - Math.sin(x * 0.11) * 0.6) < 1.2;

/** Surface d'une boîte à l'endroit (x, z) : une terre est herbeuse (ou la sente), une grande falaise est moussue. */
export function surfaceOf(b: Solid, x: number, z: number): Surface {
    const kind = b.kind ?? 'rock';
    if (kind === 'isle') return onPath(x, z) ? 'dirt' : 'grass';
    if (kind === 'cliff') return b.w * b.d >= 100 ? (onPath(x, z) ? 'dirt' : 'grass') : 'stone';
    return LOOK_SURFACE[kind] ?? 'stone';
}

/** Ce que foulent les pieds de Brin en (x, y, z) : la boîte dont le dessus est sous lui, ou l'eau peu profonde. */
const standsOn = (b: Solid, x: number, y: number, z: number, radius: number) =>
    Math.abs(b.y + b.h - y) <= 0.08 &&
    x + radius > b.x &&
    x - radius < b.x + b.w &&
    z + radius > b.z &&
    z - radius < b.z + b.d;

export function surfaceUnder(room: Room, x: number, y: number, z: number, radius = 0.35): Surface {
    let best: Solid | null = null;
    // Une plateforme posée sur l'eau (nénuphar, tronc) passe avant l'eau ; la plus haute l'emporte.
    for (const b of room.solids) if (standsOn(b, x, y, z, radius) && (!best || b.y + b.h > best.y + best.h)) best = b;
    if (best) return surfaceOf(best, x, z);
    for (const w of room.water ?? []) {
        const inside = x > w.x && x < w.x + w.w && z > w.z && z < w.z + w.d;
        if (inside && y < w.y + w.h + 0.15) return 'water';
    }
    return 'grass';
}

// ——— Voix ———

export interface VoiceSlot {
    /** Son joué (chaîne vide : libre), sa priorité, son début et sa fin prévue (s, horloge audio). */
    id: string;
    priority: number;
    started: number;
    ends: number;
}

export const createSlots = (count: number): VoiceSlot[] =>
    Array.from({ length: count }, () => ({ id: '', priority: 0, started: 0, ends: 0 }));

/**
 * La voix à prendre pour un son (-1 : on ne le joue pas). Au-delà de `max` lectures de ce son, la plus ancienne est
 * reprise ; sinon une voix libre ; sinon celle du son le moins important (le plus ancien à priorité égale), si elle
 * ne l'est pas plus que le nouveau.
 */
/** La voix `v` cède-t-elle avant `w` (moins importante, ou plus ancienne à priorité égale) ? */
const weaker = (v: VoiceSlot, w: VoiceSlot | undefined) =>
    !w || v.priority < w.priority || (v.priority === w.priority && v.started < w.started);

export function allocate(slots: VoiceSlot[], id: string, priority: number, max: number, now: number): number {
    let same = 0;
    let oldestSame = -1;
    let free = -1;
    let weakest = -1;
    for (let i = 0; i < slots.length; i += 1) {
        const v = slots[i]!;
        if (v.ends <= now || v.id === '') {
            if (free < 0) free = i;
            continue;
        }
        if (v.id === id) {
            same += 1;
            if (weaker(v, slots[oldestSame])) oldestSame = i; // même son, même priorité : le plus ancien
        }
        if (weaker(v, slots[weakest])) weakest = i;
    }
    if (same >= max) return oldestSame;
    if (free >= 0) return free;
    return weakest >= 0 && slots[weakest]!.priority <= priority ? weakest : -1;
}

// ——— Éclats enchaînés et minuteur ———

/** Gamme pentatonique majeure : chaque éclat ramassé vite après le précédent monte d'un degré. */
export const LADDER = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21] as const;
/** Délai (s) au-delà duquel la série repart de la note de base. */
export const CHAIN_WINDOW = 0.9;

export interface Chain {
    step: number;
    last: number;
}

/** Demi-tons de l'éclat ramassé à `now` ; au sommet, la série alterne entre les deux dernières notes. */
export function chainNote(c: Chain, now: number): number {
    if (now - c.last > CHAIN_WINDOW) c.step = 0;
    else c.step += 1;
    c.last = now;
    const top = LADDER.length - 1;
    const i = c.step <= top ? c.step : top - ((c.step - top) % 2);
    return LADDER[i]!;
}

/** Intervalle du tic d'un défi selon le temps restant : chaque seconde, puis plus serré à la fin. */
export function tickInterval(left: number): number {
    if (left > 5) return 1;
    if (left > 2.5) return 0.5;
    return 0.25;
}

/** Le minuteur a-t-il passé un tic entre `before` et `after` (secondes restantes) ? 0 : non, 1 : tic, 2 : tic pressant. */
export function trialTick(before: number, after: number): 0 | 1 | 2 {
    if (after <= 0 || before <= after) return 0;
    const step = tickInterval(after);
    if (Math.ceil(before / step - 1e-6) === Math.ceil(after / step - 1e-6)) return 0;
    return after <= 3 ? 2 : 1;
}

// ——— Distance, air, occlusion ———

/** Fondu à zéro dans le dernier cinquième de la portée `far` (pas de son qui disparaît d'un coup). */
export const farFade = (d: number, far: number) => Math.min(1, Math.max(0, (far - d) / (far * 0.2)));

/** Volume selon la distance (modèle « inverse » de Web Audio, comme le panoramique), fondu avant `far`. */
export function distanceGain(d: number, ref: number, far: number): number {
    if (d >= far) return 0;
    return (ref / (ref + Math.max(0, d - ref))) * farFade(d, far);
}

/** Fréquence de coupure de l'air : les sons lointains perdent leurs aigus. */
export function airCutoff(d: number): number {
    return Math.max(900, Math.min(20000, 20000 / (1 + Math.max(0, d - 4) / 10)));
}

/** Point de la boîte le plus proche de (x, y, z), écrit dans `out` (source étendue : rivière, lac, rideau d'eau). */
export function closestInBox(b: Box, x: number, y: number, z: number, out: { x: number; y: number; z: number }) {
    out.x = Math.min(b.x + b.w, Math.max(b.x, x));
    out.y = Math.min(b.y + b.h, Math.max(b.y, y));
    out.z = Math.min(b.z + b.d, Math.max(b.z, z));
    return out;
}

/** Intervalle [t0, t1] du segment dans une tranche ; réutilisé (aucune allocation). */
const span = { t0: 0, t1: 1 };

/** Réduit `span` à la partie du segment (départ a, avance d) comprise entre lo et hi ; faux si elle est vide. */
function slab(a: number, d: number, lo: number, hi: number): boolean {
    if (hi <= lo) return false;
    if (Math.abs(d) < 1e-9) return a > lo && a < hi;
    const u = (lo - a) / d;
    const v = (hi - a) / d;
    span.t0 = Math.max(span.t0, Math.min(u, v));
    span.t1 = Math.min(span.t1, Math.max(u, v));
    return span.t0 < span.t1;
}

/** Le segment AB traverse-t-il la boîte (réduite de `inset` : un point posé sur sa face ne compte pas) ? */
export function segmentHitsBox(
    b: Box,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    inset = 0.15
): boolean {
    span.t0 = 0;
    span.t1 = 1;
    return (
        slab(ax, bx - ax, b.x + inset, b.x + b.w - inset) &&
        slab(ay, by - ay, b.y + inset, b.y + b.h - inset) &&
        slab(az, bz - az, b.z + inset, b.z + b.d - inset)
    );
}

/** Un mur du décor (terre, falaise, rocher) masque-t-il la source vue de l'auditeur ? */
export function occluded(
    solids: readonly Solid[],
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number
): boolean {
    for (const b of solids) {
        if (b.live || b.h < 1.2) continue;
        if (segmentHitsBox(b, ax, ay, az, bx, by, bz)) return true;
    }
    return false;
}

/** Un plafond au-dessus de (x, y, z), à moins de 5 cases : grotte ou surplomb (plus de réverbération). */
export function underCeiling(solids: readonly Solid[], x: number, y: number, z: number): boolean {
    for (const b of solids) {
        if (b.live || b.y < y + 1.5 || b.y > y + 5) continue;
        if (x > b.x && x < b.x + b.w && z > b.z && z < b.z + b.d) return true;
    }
    return false;
}

// ——— Zones et mélange ———

export interface Mix {
    /** Sous-bois (forêt dense au sol), hauteurs (plateau du Haut-Bois, couronne), au-dessus du lac, sous un plafond. */
    forest: number;
    high: number;
    lake: number;
    cave: number;
    /** Ce qui en découle : vent, insectes, cadence des oiseaux (appels par minute), envoi vers la réverbération. */
    wind: number;
    insects: number;
    birds: number;
    reverb: number;
}

export const createMix = (): Mix => ({
    forest: 1,
    high: 0,
    lake: 0,
    cave: 0,
    wind: 0.6,
    insects: 1,
    birds: 14,
    reverb: 0.12,
});

const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/**
 * Mélange de l'ambiance là où est Brin. `lakeBox` : l'étendue du lac (ou null) ; `cave` : sous un plafond.
 * Au-dessus du lac, ni insectes ni oiseaux proches, plus de vent ; en hauteur, plus de vent, moins d'insectes ;
 * sous un plafond, le vent tombe et la réverbération monte.
 */
export function zoneMix(x: number, y: number, z: number, lakeBox: Box | null, cave: boolean, out: Mix): Mix {
    const high = smooth(5, 9, y);
    let lake = 0;
    // Au-dessus de l'eau, de plus en plus en s'éloignant de la rive.
    if (lakeBox && x > lakeBox.x && x < lakeBox.x + lakeBox.w && z > lakeBox.z && z < lakeBox.z + lakeBox.d)
        lake = smooth(lakeBox.x, lakeBox.x + 10, x);
    const shelter = cave ? 1 : 0;
    out.high = high;
    out.lake = lake;
    out.cave = shelter;
    out.forest = Math.max(0, 1 - lake) * (1 - high * 0.4);
    out.wind = (0.55 + high * 0.4 + lake * 0.3) * (1 - shelter * 0.7);
    out.insects = out.forest * (1 - high * 0.6) * (1 - shelter * 0.6);
    out.birds = 4 + out.forest * 12 + high * 4;
    out.reverb = 0.1 + shelter * 0.45 + out.forest * 0.04 - high * 0.04;
    return out;
}

/** Glissement d'une valeur vers sa cible (lissage exponentiel indépendant de la cadence d'images). */
export const approach = (value: number, target: number, rate: number, dt: number) =>
    value + (target - value) * (1 - Math.exp(-rate * dt));
