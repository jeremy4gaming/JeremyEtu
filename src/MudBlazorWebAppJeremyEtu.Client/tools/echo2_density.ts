// Echo v2 : mesure de la densité de jeu d'un niveau (sans rendu, déterministe). Règles et cibles :
// docs/echo/densite.md. Usage : node tools/echo2_density.ts [foret|royaume] [--json]
//
// Ce que l'on compte :
// - « interaction » : tout ce avec quoi Brin peut faire quelque chose (cachette, champignon, fleur-rebond, colonne
//   d'air, câble, courant, plateforme vivante ou rythmée, interrupteur, porte, défi, course, habitant, Ronceur,
//   gardien, lanterne, Goutte, souvenir, objet de quête) ; les éclats sont comptés à part (guidage, pas une action) ;
// - le long des « fils » (rubans d'éclats du Gué vers chaque quartier, ou le chemin de la forêt) : interactions à
//   moins de `NEAR` cases (à plat), plus long tronçon sans aucune (en cases et en secondes de course) ;
// - par quartier : nombre et variété des sortes d'interactions, part du sol marchable à plus de `EMPTY` cases de toute
//   interaction (le « vide ») ;
// - depuis chaque lanterne : points d'intérêt (Gouttes, repères) visibles à moins de `SIGHT` cases (ligne de vue sur
//   le relief seul ; les boîtes ne cachent rien : estimation haute).

import { heightAt, type Heightfield } from '../Scripts/echo2/Heightfield.ts';
import type { Room, Solid } from '../Scripts/echo2/Room.ts';

/** Vitesse de course de Brin (cases par seconde, DEFAULT_TUNING). */
export const RUN = 7.35;
/** Une interaction « sur le chemin » : à moins de NEAR cases à plat. */
export const NEAR = 8;
/** Un endroit « vide » : aucune interaction à moins de EMPTY cases (≈ 2 s de course). */
export const EMPTY = 15;
/** Portée de la vue pour les points d'intérêt. */
export const SIGHT = 160;

export interface Spot {
    x: number;
    y: number;
    z: number;
    /** Sorte d'interaction (variété) : 'cosse', 'champignon', 'fleur', 'air', 'tyrolienne', … */
    sort: string;
    /** Récompense (Goutte, souvenir, cachette, objet) plutôt qu'outil de mouvement. */
    reward: boolean;
}

type Push = (x: number, y: number, z: number, sort: string, reward?: boolean) => void;

/** Mécaniques du monde ouvert (MechanicTypes.ts). */
function mechanicSpots(room: Room, push: Push): void {
    for (const t of room.trials ?? []) push(t.x, t.y, t.z, 'défi');
    for (const r of room.races ?? []) push(r.start.x, r.start.y, r.start.z, 'course');
    for (const d of room.dwellers ?? []) push(d.x, d.y, d.z, 'habitant');
    for (const b of room.blooms ?? []) push(b.x, b.y, b.z, 'fleur-rebond');
    for (const u of room.updrafts ?? []) push(u.x, u.y, u.z, "courant d'air");
    cableSpots(room, push);
}

/** Câbles (tyroliennes, lianes) aux deux bouts, courants d'eau, interrupteurs, gardiens. */
function cableSpots(room: Room, push: Push): void {
    for (const c of room.cables ?? []) {
        const sort = c.kind === 'zip' ? 'tyrolienne' : 'liane';
        push(c.a.x, c.a.y, c.a.z, sort);
        push(c.b.x, c.b.y, c.b.z, sort);
    }
    for (const c of room.currents ?? []) push(c.x + c.w / 2, c.y, c.z + c.d / 2, "courant d'eau");
    for (const s of room.switches ?? []) push(s.x, s.y, s.z, s.kind === 'plate' ? 'plaque' : 'bouton');
    for (const g of room.guardians ?? []) push(g.x, g.y, g.z, 'gardien');
}

/** Boîtes qui font quelque chose : plateformes vivantes et rythmées, champignons. */
function solidSpots(room: Room, push: Push): void {
    const top = (b: Solid, sort: string) => push(b.x + b.w / 2, b.y + b.h, b.z + b.d / 2, sort);
    for (const l of room.lives ?? []) top(room.solids[l.solid]!, l.kind === 'sink' ? 'nénuphar' : 'navette');
    for (const r of room.rhythms ?? []) top(room.solids[r.solid]!, `rythme ${r.kind}`);
    for (const b of room.solids) if ((b.bounce || b.kind === 'mushroom') && !b.live) top(b, 'champignon');
}

/** Objets à ramasser visibles (hors éclats, rosée, contenu des cachettes et prix qui n'apparaissent qu'après). */
function pickupSpots(room: Room, push: Push): void {
    const sortOf: Record<string, string> = { item: 'objet de quête', memory: 'souvenir', drop: 'Goutte' };
    for (const p of room.pickups ?? []) {
        const sort = sortOf[p.kind];
        if (!sort || p.inside !== undefined || p.prize !== undefined || p.after) continue;
        push(p.x, p.y, p.z, sort, true);
    }
}

/** Toutes les interactions d'une salle (sans les éclats). */
export function spots(room: Room): Spot[] {
    const out: Spot[] = [];
    const push: Push = (x, y, z, sort, reward = false) => out.push({ x, y, z, sort, reward });
    for (const c of room.caches ?? []) push(c.x, c.y, c.z, c.golden ? 'cosse dorée' : c.kind, true);
    for (const f of room.foes ?? []) push(f.x, f.y, f.z, 'Ronceur');
    for (const c of room.checkpoints ?? []) push(c.x, c.y, c.z, 'lanterne');
    mechanicSpots(room, push);
    solidSpots(room, push);
    pickupSpots(room, push);
    return out;
}

/** Repères (types de décor visibles de loin). */
const LANDMARKS = new Set(['tower', 'needle', 'giantTree', 'waterfall', 'arch', 'mill', 'spring', 'menhir', 'cairn']);

export interface RouteReport {
    name: string;
    length: number;
    shards: number;
    near: number;
    perHundred: number;
    perMinute: number;
    longestGap: number;
    longestGapSeconds: number;
    /** Part du fil (en longueur) à plus de NEAR cases de toute interaction. */
    bare: number;
    /** Tronçons nus de plus de GAP cases : début, fin (x, z) et longueur, pour savoir où poser. */
    gaps: { from: P2; to: P2; length: number }[];
}

/** Un tronçon nu signalé : plus de GAP cases (≈ 4 s de course) sans rien à faire. */
export const GAP = 30;

type P2 = readonly [number, number];

function sampleRoute(points: readonly P2[], step = 1): P2[] {
    const out: P2[] = [];
    for (let i = 0; i + 1 < points.length; i += 1) {
        const [ax, az] = points[i]!;
        const [bx, bz] = points[i + 1]!;
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
        for (let j = 0; j < n; j += 1) out.push([ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n]);
    }
    out.push(points[points.length - 1]!);
    return out;
}

export function measureRoute(room: Room, name: string, points: readonly P2[]): RouteReport {
    const all = spots(room);
    const samples = sampleRoute(points);
    const near2 = NEAR * NEAR;
    const seen = new Set<Spot>();
    let gap = 0;
    let longest = 0;
    let bareCount = 0;
    const gaps: { from: P2; to: P2; length: number }[] = [];
    const close = (i: number) => {
        if (gap > GAP) gaps.push({ from: samples[i - gap]!, to: samples[i - 1]!, length: gap });
    };
    for (let i = 0; i < samples.length; i += 1) {
        const [x, z] = samples[i]!;
        let hit = false;
        for (const s of all) {
            const d2 = (s.x - x) ** 2 + (s.z - z) ** 2;
            if (d2 < near2) {
                hit = true;
                seen.add(s);
            }
        }
        if (hit) {
            close(i);
            gap = 0;
        } else {
            gap += 1;
            bareCount += 1;
            longest = Math.max(longest, gap);
        }
    }
    close(samples.length);
    const length = samples.length - 1;
    let shards = 0;
    for (const p of room.pickups ?? []) {
        if (p.kind !== 'shard' || p.inside !== undefined) continue;
        for (const [x, z] of samples)
            if ((p.x - x) ** 2 + (p.z - z) ** 2 < 4) {
                shards += 1;
                break;
            }
    }
    return {
        name,
        length,
        shards,
        near: seen.size,
        perHundred: (100 * seen.size) / length,
        perMinute: (60 * seen.size) / (length / RUN),
        longestGap: longest,
        longestGapSeconds: longest / RUN,
        bare: bareCount / samples.length,
        gaps,
    };
}

export interface AreaReport {
    name: string;
    area: number;
    spots: number;
    rewards: number;
    per10k: number;
    sorts: string[];
    /** Part des cases marchables (hors eau) à plus de EMPTY cases de toute interaction. */
    empty: number;
    dwellers: number;
    foes: number;
    landmarks: number;
    /** Éléments de décor posés (hors marqueurs de biome) par 10 000 cases². */
    decor: number;
}

interface Rect {
    name: string;
    x: number;
    z: number;
    w: number;
    d: number;
}

const inRect = (r: Rect, x: number, z: number) => x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d;

/** Le quartier d'un point : le plus petit rectangle qui le contient. */
function owner(rects: Rect[], x: number, z: number): Rect | undefined {
    let best: Rect | undefined;
    for (const r of rects) if (inRect(r, x, z) && (!best || r.w * r.d < best.w * best.d)) best = r;
    return best;
}

const ground = (room: Room, x: number, z: number) => {
    const f = room.terrain?.[0];
    return f ? heightAt(f, x, z) : 0;
};
const wet = (room: Room, x: number, z: number, y: number) =>
    (room.water ?? []).some((w) => x > w.x && x < w.x + w.w && z > w.z && z < w.z + w.d && y < w.y + w.h);

export function measureAreas(room: Room, rects: Rect[]): AreaReport[] {
    const all = spots(room);
    const cell = 8;
    return rects.map((r) => {
        const mine = all.filter((s) => owner(rects, s.x, s.z) === r);
        let walk = 0;
        let empty = 0;
        for (let x = r.x + cell / 2; x < r.x + r.w; x += cell)
            for (let z = r.z + cell / 2; z < r.z + r.d; z += cell) {
                if (owner(rects, x, z) !== r) continue;
                const y = ground(room, x, z);
                if (!Number.isFinite(y) || wet(room, x, z, y)) continue;
                walk += 1;
                if (!all.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < EMPTY * EMPTY)) empty += 1;
            }
        let area = 0;
        for (let x = r.x + 2; x < r.x + r.w; x += 4)
            for (let z = r.z + 2; z < r.z + r.d; z += 4) if (owner(rects, x, z) === r) area += 16;
        return {
            name: r.name,
            area,
            spots: mine.length,
            rewards: mine.filter((s) => s.reward).length,
            per10k: (10000 * mine.length) / area,
            sorts: [...new Set(mine.map((s) => s.sort))].sort(),
            empty: walk ? empty / walk : 0,
            dwellers: mine.filter((s) => s.sort === 'habitant').length,
            foes: mine.filter((s) => s.sort === 'Ronceur').length,
            landmarks: (room.decor ?? []).filter((d) => LANDMARKS.has(d.type) && owner(rects, d.x, d.z) === r).length,
            decor:
                (10000 *
                    (room.decor ?? []).filter((d) => !d.type.startsWith('biome:') && owner(rects, d.x, d.z) === r)
                        .length) /
                area,
        };
    });
}

export interface ViewReport {
    name: string;
    /** Points d'intérêt visibles à moins de 60 cases (proches : « que faire maintenant »). */
    close: number;
    /** Points d'intérêt visibles à moins de SIGHT cases (lointains : « où aller ensuite »). */
    far: number;
}

/** Ligne de vue sur le relief : aucun échantillon du sol au-dessus du segment. */
function clear(field: Heightfield | undefined, a: [number, number, number], b: [number, number, number]): boolean {
    if (!field) return true;
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 2);
    for (let i = 1; i < n; i += 1) {
        const t = i / n;
        const h = heightAt(field, a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t);
        if (h > a[1] + (b[1] - a[1]) * t + 0.3) return false;
    }
    return true;
}

export function measureViews(room: Room): ViewReport[] {
    const field = room.terrain?.[0];
    const pois: [number, number, number][] = [];
    for (const p of room.pickups ?? []) if (p.kind === 'drop' || p.kind === 'memory') pois.push([p.x, p.y + 0.5, p.z]);
    for (const d of room.decor ?? []) if (LANDMARKS.has(d.type)) pois.push([d.x, d.y + Math.max(2, d.h ?? 4), d.z]);
    for (const t of room.trials ?? []) pois.push([t.x, t.y + 1, t.z]);
    for (const d of room.dwellers ?? []) pois.push([d.x, d.y + 1, d.z]);
    return (room.checkpoints ?? []).map((c, i) => {
        const eye: [number, number, number] = [c.x, c.y + 1.7, c.z];
        let close = 0;
        let far = 0;
        for (const p of pois) {
            const dist = Math.hypot(p[0] - eye[0], p[2] - eye[2]);
            if (dist < 2 || dist > SIGHT || !clear(field, eye, p)) continue;
            far += 1;
            if (dist < 60) close += 1;
        }
        return { name: c.name ?? `jalon ${i + 1}`, close, far };
    });
}

/** Les fils du royaume (rubans d'éclats posés par Kingdom*.ts, du Gué vers chaque quartier). */
export const KINGDOM_ROUTES: Record<string, readonly P2[]> = {
    'Gué → Gorge': [
        [-4, 24],
        [-30, 8],
        [-50, -10],
        [-74, -49],
        [-106, -87],
        [-138, -123],
        [-170, -159],
        [-186, -186],
    ],
    'Gué → Haut-Bois': [
        [-2, -36],
        [8, -60],
        [20, -96],
        [28, -130],
        [30, -160],
    ],
    'Gué → Lac': [
        [36, 20],
        [70, 14],
        [100, 6],
        [122, -2],
    ],
    'Gué → Ruines': [
        [40, 30],
        [90, 70],
        [108, 130],
        [150, 176],
        [200, 214],
    ],
    'Gué → Prés': [
        [-6, 36],
        [-30, 70],
        [-60, 110],
        [-90, 164],
    ],
    'Gué → Pic': [
        [-8, 26],
        [-60, 30],
        [-110, 30],
        [-150, 30],
    ],
    'Gué → Grottes': [
        [4, 36],
        [-8, 66],
        [6, 84],
        [20, 98],
    ],
};

/** Le chemin de la forêt (tutoriel) : de la clairière à l'arche, le long de z = 0. */
export const FOREST_ROUTE: readonly P2[] = [
    [2, 0],
    [200, 0],
];

async function main(): Promise<void> {
    const which = process.argv[2] ?? 'royaume';
    const json = process.argv.includes('--json');
    let room: Room;
    let routes: Record<string, readonly P2[]>;
    let rects: Rect[];
    if (which === 'foret') {
        const { buildForest } = await import('../Scripts/echo2/Forest.ts');
        room = buildForest();
        routes = { 'Clairière → Source': FOREST_ROUTE };
        rects = [{ name: 'Le Bois des Sources', x: -10, z: -30, w: 225, d: 60 }];
    } else {
        const { buildKingdomPlan } = await import('../Scripts/echo2/Kingdom.ts');
        room = buildKingdomPlan().room;
        routes = KINGDOM_ROUTES;
        rects = room.districts ?? [];
    }
    const report = {
        routes: Object.entries(routes).map(([n, pts]) => measureRoute(room, n, pts)),
        areas: measureAreas(room, rects),
        views: measureViews(room),
    };
    if (json) {
        console.log(JSON.stringify(report, null, 2));
        return;
    }
    const f = (v: number, d = 1) => v.toFixed(d).replace('.', ',');
    console.log(`\n## Fils (interaction à < ${NEAR} cases ; course ${RUN} c/s)\n`);
    console.log('| Fil | Long. | Éclats | Interactions | /100 cases | /min | Plus long vide | Part nue |');
    console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const r of report.routes)
        console.log(
            `| ${r.name} | ${r.length} | ${r.shards} | ${r.near} | ${f(r.perHundred)} | ${f(r.perMinute)} | ${r.longestGap} c (${f(r.longestGapSeconds)} s) | ${f(100 * r.bare, 0)} % |`
        );
    console.log(`\nTronçons nus de plus de ${GAP} cases (de → à) :`);
    for (const r of report.routes)
        for (const g of r.gaps)
            console.log(
                `- ${r.name} : (${g.from.map((v) => v.toFixed(0)).join(' ; ')}) → (${g.to.map((v) => v.toFixed(0)).join(' ; ')}), ${g.length} c`
            );
    console.log(`\n## Quartiers (vide : sol marchable à > ${EMPTY} cases de toute interaction)\n`);
    console.log(
        '| Quartier | Aire | Interactions | Récompenses | /10 000 c² | Sortes | Vide | Habitants | Ronceurs | Repères | Décor /10 000 c² |'
    );
    console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const a of report.areas)
        console.log(
            `| ${a.name} | ${a.area} | ${a.spots} | ${a.rewards} | ${f(a.per10k)} | ${a.sorts.length} (${a.sorts.join(', ')}) | ${f(100 * a.empty, 0)} % | ${a.dwellers} | ${a.foes} | ${a.landmarks} | ${f(a.decor, 0)} |`
        );
    console.log(`\n## Vues depuis les lanternes (points d'intérêt visibles sur le relief)\n`);
    console.log('| Lanterne | < 60 cases | < 160 cases |');
    console.log('| --- | --- | --- |');
    for (const v of report.views) console.log(`| ${v.name} | ${v.close} | ${v.far} |`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
