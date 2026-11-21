// Le relief du Royaume des Sources (premier royaume ouvert d'Echo v2) : une fonction de hauteur pure et déterministe,
// échantillonnée en champ de hauteurs (Heightfield.ts) pour les collisions et le rendu. Repère : x vers l'est, z vers
// le sud, y vers le haut, une unité = une case ; l'eau basse (rivière, lac) affleure en y = 0.
// Les grandes masses, de la plus basse à la plus haute (plan détaillé : docs/echo/royaume-sources.md) :
//   - le Gué des Lanternes (centre, 3) : prairie de part et d'autre de la rivière ;
//   - les Prés Venteux (sud-ouest, 6 à 30) : collines rondes ;
//   - le Haut-Bois (nord, 18) : plateau forestier de l'arbre géant ;
//   - les Ruines de la Source (sud-est, terrasses 12, 18, 24) ;
//   - les Hauts de la Cascade (nord-ouest, 44), fendus par la gorge où coule la rivière, avec le bassin haut (42) ;
//   - le Lac Miroir (est) : cuvette sous l'eau, îles, l'Aiguille ;
//   - le Pic des Vents (ouest, 130) ; la Butte Creuse (sud) : enceinte des Grottes Lumineuses ;
//   - une couronne de montagnes (jusqu'à ~90) ferme le royaume.
// Pentes : ≤ 45° partout où l'on doit marcher (raccords larges) ; les parois de la gorge, du pic et de l'Aiguille sont
// plus raides (des murs : on y grimpe par des corniches posées en boîtes).

/** Surface de l'eau basse (rivière, lac) et du bassin haut, au-dessus de la grande cascade. */
export const LOW_WATER = 0;
export const HIGH_WATER = 42;

/** Étendue du champ de hauteurs (cases) et pas d'échantillonnage. */
export const RELIEF = { x: -320, z: -320, w: 640, d: 640, cell: 2 } as const;

type P2 = readonly [number, number];

/** La rivière, du pied de la grande cascade jusqu'au lac (largeur d'eau ~14). */
export const RIVER: readonly P2[] = [
    [-186, -210],
    [-160, -168],
    [-128, -132],
    [-96, -96],
    [-64, -58],
    [-30, -18],
    [0, 0],
    [36, 8],
    [72, 0],
    [118, -6],
];

/** Le tronçon de la rivière qui coule dans la gorge. */
const GORGE_LINE = RIVER.slice(0, 6);

/** Centres et altitudes de référence. */
export const SITES = {
    hub: { x: 0, z: 0, y: 3 },
    tree: { x: 30, z: -178, y: 18 },
    fall: { x: -190, z: -216 },
    basin: { x: -208, z: -248 },
    peak: { x: -238, z: 52, y: 130 },
    shelf: { x: -196, z: 44, y: 70 },
    needle: { x: 212, z: -12 },
    sanctum: { x: 222, z: 250, y: 24 },
    butte: { x: 38, z: 112 },
} as const;

/** Le déversoir du bassin haut vers la grande cascade. */
const SPILLWAY: readonly P2[] = [
    [SITES.basin.x, SITES.basin.z],
    [SITES.fall.x, SITES.fall.z],
];
/** L'entrée des Grottes : un couloir au nord-ouest de la Butte. */
export const CAVE_DOOR: readonly P2[] = [
    [SITES.butte.x, SITES.butte.z],
    [SITES.butte.x - 44, SITES.butte.z - 36],
];

export const smoothstep = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Bruit de valeur lisse (déterministe), environ dans [-1, 1]. */
function hash(ix: number, iz: number): number {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}
function noise(x: number, z: number): number {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = lerp(hash(ix, iz), hash(ix + 1, iz), ux);
    const b = lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), ux);
    return lerp(a, b, uz);
}
/** Trois octaves, longueur d'onde de base `scale` cases. */
export function fbm(x: number, z: number, scale: number): number {
    const u = x / scale;
    const v = z / scale;
    return noise(u, v) * 0.57 + noise(u * 2.1 + 17, v * 2.1 - 9) * 0.29 + noise(u * 4.3 - 31, v * 4.3 + 5) * 0.14;
}

/** Distance de (x, z) à la ligne brisée `line`, et l'avancement (0 → 1) le long d'elle au point le plus proche. */
export function nearLine(line: readonly P2[], x: number, z: number): { dist: number; along: number } {
    let best = Infinity;
    let along = 0;
    let total = 0;
    const lengths: number[] = [];
    for (let i = 1; i < line.length; i += 1)
        lengths.push(Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
    for (const l of lengths) total += l;
    let run = 0;
    for (let i = 1; i < line.length; i += 1) {
        const [ax, az] = line[i - 1]!;
        const [bx, bz] = line[i]!;
        const l = lengths[i - 1]!;
        const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l)));
        const d = Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t));
        if (d < best) {
            best = d;
            along = (run + t * l) / total;
        }
        run += l;
    }
    return { dist: best, along };
}

/** Distance signée à un rectangle (négative dedans). */
function rect(x: number, z: number, x0: number, x1: number, z0: number, z1: number): number {
    const dx = Math.max(x0 - x, x - x1);
    const dz = Math.max(z0 - z, z - z1);
    return dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
}

/** Les Prés Venteux : collines rondes de 6 à ~30. */
function meadow(x: number, z: number): number {
    const hills = Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.038 - 0.4) + 0.6 * Math.sin((x + z) * 0.027 + 2);
    return 15 + hills * 8 + fbm(x, z, 40) * 4;
}

/** Les Ruines : trois terrasses (12, 18, 24) qui montent vers le sanctuaire, raccordées par des talus. */
function ruins(x: number, z: number): number {
    const d = Math.hypot(x - SITES.sanctum.x, z - SITES.sanctum.z);
    return 12 + 6 * smoothstep(92, 80, d) + 6 * smoothstep(48, 38, d);
}

/** Distance au sommet, déformée en cinq contreforts. */
const peakDist = (x: number, z: number) =>
    Math.hypot(x - SITES.peak.x, z - SITES.peak.z) *
    (1 + 0.08 * Math.sin(Math.atan2(z - SITES.peak.z, x - SITES.peak.x) * 5));

/** Route du Pic : de 24 (sud-est) à 70 (le Belvédère), en tournant presque une fois autour de la montagne. */
export const PEAK_ROAD = { from: 0.59, span: 5.5, y0: 24, y1: 70, half: 4 } as const;

const cone = (d: number) => (d < 135 ? SITES.peak.y * (1 - d / 135) ** 1.55 : 0);
/** Rayon où la montagne atteint la hauteur `y` (inverse de `cone`). */
const coneRadius = (y: number) => 135 * (1 - (Math.min(y, SITES.peak.y) / SITES.peak.y) ** (1 / 1.55));

/** La route au point (x, z) : sa hauteur et l'écart à son axe (null hors de son tracé). */
export function peakRoad(x: number, z: number): { y: number; off: number; weight: number } | null {
    let a = Math.atan2(z - SITES.peak.z, x - SITES.peak.x);
    while (a < PEAK_ROAD.from - 1) a += Math.PI * 2;
    const u = (a - PEAK_ROAD.from) / PEAK_ROAD.span;
    if (u > 1 || u < -0.15) return null;
    // Elle arrive à 70 un peu avant le bout (de plain-pied sur le Belvédère). Avant son départ, une rampe plus raide (pente de 1 sur 5) qui sort du terrain.
    const y = u < 0 ? PEAK_ROAD.y0 + u * 60 : Math.min(PEAK_ROAD.y1, lerp(PEAK_ROAD.y0, PEAK_ROAD.y1 + 4, u));
    return { y, off: peakDist(x, z) - coneRadius(y + 8), weight: smoothstep(-0.15, -0.1, u) };
}

/** Le point de l'axe de la route à l'avancement `u` (0 : départ à 24, 1 : le Belvédère), et la direction du sommet. */
export function peakRoadPoint(u: number): { x: number; y: number; z: number; inX: number; inZ: number } {
    const a = PEAK_ROAD.from + u * PEAK_ROAD.span;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    let lo = 0;
    let hi = 150;
    for (let i = 0; i < 40; i += 1) {
        const mid = (lo + hi) / 2;
        const road = peakRoad(SITES.peak.x + cx * mid, SITES.peak.z + cz * mid);
        if (!road || road.off < 0) lo = mid;
        else hi = mid;
    }
    const x = SITES.peak.x + cx * lo;
    const z = SITES.peak.z + cz * lo;
    return { x, y: peakRoad(x, z)?.y ?? 0, z, inX: -cx, inZ: -cz };
}

/** Le Pic des Vents : bas des flancs en pente douce, haut en parois ; un épaulement plat à 70 (le Belvédère). */
function peak(x: number, z: number): number {
    const d = peakDist(x, z);
    const sd = Math.hypot(x - SITES.shelf.x, z - SITES.shelf.z);
    const shelf = sd < 26 ? lerp(SITES.shelf.y, 0, smoothstep(16, 26, sd)) : 0;
    const h = Math.max(cone(d), sd < 16 ? SITES.shelf.y : Math.min(SITES.shelf.y, shelf)) + fbm(x, z, 18) * 2;
    // La route taillée dans le flanc : plate sur sa largeur, raccordée en talus côté vallée, en paroi côté montagne.
    const road = peakRoad(x, z);
    if (!road || Math.abs(road.off) > PEAK_ROAD.half + 6) return h;
    return lerp(h, road.y, road.weight * smoothstep(PEAK_ROAD.half + 6, PEAK_ROAD.half, Math.abs(road.off)));
}

/** Les îles du lac (centre x, z, rayon, hauteur du dessus). */
export const ISLES: readonly [number, number, number, number][] = [
    [166, -64, 14, 4],
    [212, -12, 24, 6],
    [252, 72, 13, 5],
    [182, 84, 10, 3],
    [272, -104, 10, 4],
    [148, 44, 7, 2.5],
];

function lake(x: number, z: number, h: number): number {
    const inLake = smoothstep(8, -26, rect(x, z, 128, 300, -150, 130));
    let out = lerp(h, -8 + fbm(x, z, 30) * 1.5, inLake);
    for (const [cx, cz, r, top] of ISLES) {
        const d = Math.hypot(x - cx, z - cz);
        out = Math.max(out, lerp(top, -8, smoothstep(r * 0.45, r + 12, d)) + fbm(x, z, 9) * 0.6 * smoothstep(r, 0, d));
    }
    return out;
}

/** La gorge : de la grande cascade jusqu'à sa sortie, un fond de 2 à 3 entre deux parois du plateau (44). */
function gorge(x: number, z: number, h: number): number {
    const { dist, along } = nearLine(GORGE_LINE, x, z);
    const half = 22 + 10 * Math.sin(along * 9) + 8 * along;
    const floor = 2.5 + fbm(x, z, 10) * 0.8;
    return lerp(h, floor, smoothstep(half + 7, half, dist));
}

/** Le lit de la rivière : berges en pente douce jusqu'au fond (-3) ; la surface reste à 0. */
function river(x: number, z: number, h: number): number {
    const { dist } = nearLine(RIVER, x, z);
    if (dist > 16) return h;
    const bed = lerp(-3, 1.2, smoothstep(5, 11, dist)) + smoothstep(11, 16, dist) * Math.max(0, h - 1.2);
    return Math.min(h, bed);
}

/** Le bassin haut (eau à 42), au-dessus de la grande cascade, et son déversoir vers la gorge. */
function basin(x: number, z: number, h: number): number {
    const d = Math.hypot(x - SITES.basin.x, z - SITES.basin.z);
    if (d > 60) return h;
    const lip = nearLine(SPILLWAY, x, z).dist;
    const bed = Math.min(lerp(38, 46, smoothstep(22, 32, d)), lerp(39, 46, smoothstep(4, 7, lip)));
    return h > 40 ? Math.min(h, bed) : h;
}

/** La couronne de montagnes qui ferme le royaume. */
function rim(x: number, z: number): number {
    const edge = Math.max(Math.abs(x), Math.abs(z));
    const nearPeak = smoothstep(150, 190, Math.hypot(x - SITES.peak.x, z - SITES.peak.z));
    return smoothstep(270, 318, edge) * (70 + fbm(x, z, 50) * 25) * nearPeak;
}

/** La Butte Creuse (enceinte des Grottes Lumineuses) : une butte ronde de 22, au fond creux à 3 (sous un toit de roche). */
function butte(x: number, z: number, h: number): number {
    const d = Math.hypot(x - SITES.butte.x, z - SITES.butte.z);
    const hill = lerp(22, h, smoothstep(30, 52, d));
    // L'entrée : un couloir au nord-ouest, de plain-pied avec le fond.
    const door = nearLine(CAVE_DOOR, x, z).dist;
    // La faille : une fosse d'eau (fond à -4) qui coupe la salle d'est en ouest.
    if (d < 27 && Math.abs(z - SITES.butte.z + 4) < 4) return -4;
    if (d < 26 || (door < 4 && d < 54)) return 3 + fbm(x, z, 6) * 0.3;
    if (d > 54) return Math.max(h, hill);
    return lerp(Math.min(h, 3), Math.max(h, hill), smoothstep(4, 8, door));
}

/** La hauteur du sol du royaume en (x, z). */
export function kingdomHeight(x: number, z: number): number {
    let h = 3 + fbm(x, z, 60) * 2.2;
    h = lerp(h, meadow(x, z), smoothstep(30, -30, rect(x, z, -320, 40, 90, 320)));
    h = lerp(h, 18 + fbm(x, z, 35) * 2.5, smoothstep(22, -8, rect(x, z, -70, 140, -300, -86)));
    h = lerp(h, 44 + fbm(x, z, 40) * 3, smoothstep(16, -16, rect(x, z, -320, -78, -320, -64)));
    h = lerp(h, ruins(x, z), smoothstep(22, -12, rect(x, z, 70, 320, 150, 320)));
    h = Math.max(h, peak(x, z));
    h = butte(x, z, h);
    h = lake(x, z, h);
    h = gorge(x, z, h);
    h = basin(x, z, h);
    h = river(x, z, h);
    const edge = rim(x, z);
    return edge > 0 && edge > h ? edge : h;
}
