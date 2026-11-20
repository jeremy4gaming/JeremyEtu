// Répartition du décor d'un niveau de forêt, sans Three.js (déterministe, testable) : les étages de la forêt (grands
// arbres en bosquets qui encadrent les zones de jeu, jeunes arbres, sous-bois, couvre-sol), les rives (blocs à demi
// immergés, galets, roseaux, racines, herbes hautes), les falaises (lierre, mousse qui pend, touffes, pans de roche),
// et les boîtes de collision invisibles (kind 'hidden') de tout ce qui est solide : troncs, rochers, blocs, souches,
// troncs couchés, pans de roche, panneau, lanternes, arche. Les plantes souples restent traversables.

import type { Decor, Solid } from './Room.ts';
import { hash2, propCollider } from './PropShapes.ts';

/** Bruit de valeur 2D lissé (0 → 1). */
export function vnoise(x: number, z: number): number {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const u = (x - xi) ** 2 * (3 - 2 * (x - xi));
    const v = (z - zi) ** 2 * (3 - 2 * (z - zi));
    const a = hash2(xi, zi);
    const b = hash2(xi + 1, zi);
    const c = hash2(xi, zi + 1);
    const d = hash2(xi + 1, zi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export interface Woods {
    add: (d: Decor) => void;
    solids: readonly Solid[];
    random: () => number;
    /** Vrai là où rien de solide ni d'encombrant ne doit pousser (chemin, montées, abords des plateformes de jeu). */
    clear: (x: number, z: number) => boolean;
    /** Vrai sur la sente elle-même (rien n'y pousse, pas même une touffe). */
    path: (x: number, z: number) => boolean;
    /** Vrai là où une paroi doit rester nue (rebords à attraper, rideau de la cascade). */
    bareWall: (x: number, y: number, z: number) => boolean;
    /** Niveau de l'eau. */
    water: number;
}

const top = (b: Solid) => b.y + b.h;
const edgeOf = (b: Solid, x: number, z: number) => Math.min(x - b.x, b.x + b.w - x, z - b.z, b.z + b.d - z);
const inside = (b: Solid, x: number, z: number, m = 0) =>
    x > b.x - m && x < b.x + b.w + m && z > b.z - m && z < b.z + b.d + m;

/** Les grandes terres (îles, plateaux), où pousse la forêt. */
export const lands = (solids: readonly Solid[]) =>
    solids.filter((b) => (b.kind === 'isle' || b.kind === 'cliff') && !b.live && b.w * b.d >= 30);

/**
 * Le chemin élargi : la zone `clear` donnée, plus les abords de toute boîte de jeu (petites plateformes, champignons,
 * branches, tronc de l'arbre géant, tronc tombé) : on n'y pose rien qui encombre ou cache.
 */
export function keepClear(solids: readonly Solid[], clear: (x: number, z: number) => boolean) {
    const play = solids.filter((b) => b.live || !(b.kind === 'isle' || b.kind === 'cliff') || b.w * b.d < 30);
    // Plus large autour des plateformes vivantes (elles bougent) et des cosses (on tourne autour pour les frapper).
    const margin = (b: Solid) => (b.live ? 4 : b.kind === 'log' ? 1.8 : 2.5);
    return (x: number, z: number) => clear(x, z) || play.some((b) => inside(b, x, z, margin(b)));
}

/** Point (x, z) au-dessus d'une autre terre à cette hauteur (la face n'y est pas à l'air libre). */
function covered(solids: readonly Solid[], self: Solid, x: number, y: number, z: number) {
    return solids.some(
        (b) => b !== self && !b.live && b.kind !== 'hidden' && inside(b, x, z) && b.y < y && top(b) > y - 0.2
    );
}

// ——— Boîtes de collision ———

/** Rayon du fût à hauteur de Brin et hauteur du tronc (jusque dans la couronne, hors d'atteinte), par essence. */
const TRUNKS: Record<string, [number, number]> = {
    tree: [0.3, 4.2],
    pine: [0.22, 5.2],
    birch: [0.17, 5],
    deadTree: [0.28, 3.6],
};

/** Souche (Crafted.ts) : rayon du fût et hauteur de la coupe, pour une échelle 1. */
export const STUMP = { r: 0.4, h: 0.62 };

/** Boîte du tronc d'un arbre : de la largeur du fût, du sol jusque dans la couronne (un saut ne l'atteint pas). */
export function trunkBox(type: string, x: number, y: number, z: number, scale: number): Solid | null {
    const t = TRUNKS[type];
    if (!t) return null;
    const half = t[0] * scale;
    return { x: x - half, y, z: z - half, w: half * 2, h: t[1] * scale + 1, d: half * 2, kind: 'hidden' };
}

/** Longueur et rayon d'un tronc couché d'échelle `s`. */
export const fallenLogSize = (s: number) => ({ len: 4.5 * s, r: 0.32 * s });

/** Tronc couché, selon x (rot ≈ 0) ou selon z (rot ≈ π/2) : la boîte suit le cylindre (dessus un peu rabaissé). */
export function logBox(d: Decor): Solid {
    const { len, r } = fallenLogSize(d.scale ?? 1);
    const alongZ = Math.abs(Math.sin(d.rot ?? 0)) > 0.7;
    const w = alongZ ? r * 2 : len;
    const dd = alongZ ? len : r * 2;
    return { x: d.x - w / 2, y: d.y, z: d.z - dd / 2, w, h: r * 1.75, d: dd, kind: 'hidden' };
}

const hidden = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Solid => ({
    x: x0,
    y: y0,
    z: z0,
    w: x1 - x0,
    h: y1 - y0,
    d: z1 - z0,
    kind: 'hidden',
});

/** Les boîtes des objets fabriqués : panneau, lanterne de jalon (poteau et lanterne), arche (piliers), vasque. */
export function fixtureBoxes(d: Decor): Solid[] {
    const { x, y, z } = d;
    switch (d.type) {
        case 'sign': {
            // Poteau et planche (0,95 de large, tournée de `rot`) : une seule boîte, de 0 à 1,25.
            const c = Math.abs(Math.cos(d.rot ?? 0));
            const s = Math.abs(Math.sin(d.rot ?? 0));
            const hx = 0.48 * c + 0.08 * s;
            const hz = 0.48 * s + 0.08 * c;
            return [hidden(x - hx, x + hx, y, y + 1.25, z - hz, z + hz)];
        }
        case 'lantern':
            return [
                hidden(x - 0.11, x + 0.11, y, y + 2.25, z - 0.11, z + 0.11),
                hidden(x + 0.3, x + 0.8, y + 1.4, y + 2.1, z - 0.25, z + 0.25),
            ];
        case 'arch':
            return [-1, 1].map((side) =>
                hidden(x - 0.48, x + 0.48, y, y + 5.2, z + side * 2.2 - 0.48, z + side * 2.2 + 0.48)
            );
        case 'spring':
            return [hidden(x + 3 - 1.25, x + 3 + 1.25, y, y + 0.45, z - 1.25, z + 1.25)];
        default:
            return [];
    }
}

/** La boîte de collision d'une décoration (ou rien si elle est souple) : arbre, tronc couché, objet numérisé. */
export function solidOf(d: Decor): Solid | null {
    if (d.type === 'fallenLog') return logBox(d);
    if (d.type === 'stump') {
        const s = d.scale ?? 1;
        const r = STUMP.r * s;
        return { x: d.x - r, y: d.y, z: d.z - r, w: r * 2, h: STUMP.h * s, d: r * 2, kind: 'hidden' };
    }
    return trunkBox(d.type, d.x, d.y, d.z, d.scale ?? 1) ?? propCollider(d);
}

// ——— Étages de la forêt ———

/** Les grands arbres : en bosquets (bruit), à 7 cases au moins de la ligne du chemin, loin des bords. */
function trees(w: Woods, b: Solid) {
    const cell = 3.1;
    for (let x = b.x + 1.6; x < b.x + b.w - 1.6; x += cell)
        for (let z = b.z + 1.6; z < b.z + b.d - 1.6; z += cell) {
            const px = x + (w.random() - 0.5) * cell * 0.8;
            const pz = z + (w.random() - 0.5) * cell * 0.8;
            const grove = vnoise(px * 0.09, pz * 0.09);
            const keep = w.random() < 0.25 + grove * 0.6;
            if (!keep || Math.abs(pz) < 7 || edgeOf(b, px, pz) < 1.4) continue;
            if (w.clear(px, pz) || w.clear(px + 1.5, pz) || w.clear(px - 1.5, pz)) continue;
            const kinds = vnoise(px * 0.05 + 40, pz * 0.05);
            const r = w.random();
            const type = r < 0.06 ? 'deadTree' : kinds < 0.36 ? 'pine' : kinds > 0.68 ? 'birch' : 'tree';
            const scale = 0.85 + w.random() * 0.65;
            w.add({ type, x: px, y: top(b), z: pz, scale, rot: w.random() * Math.PI * 2 });
        }
}

/** Ce qui pousse au sol, par case : jeunes arbres, arbustes, orties, fougères, fleurs, herbes, litière, cailloux. */
const GROUND: [number, string, number, number][] = [
    // [part cumulée, type, taille min, écart]
    [0.04, 'sapling', 0.7, 0.6],
    [0.11, 'shrub', 0.8, 0.6],
    [0.16, 'nettle', 0.8, 0.5],
    [0.27, 'fern', 0.8, 0.5],
    [0.41, 'tufts', 0.8, 0.6],
    [0.53, 'flowers', 0.8, 0.5],
    [0.65, 'litter', 0.8, 0.6],
    [0.72, 'weeds', 0.8, 0.5],
    [0.77, 'twigs', 0.8, 0.5],
    [0.81, 'branches', 0.8, 0.5],
    [0.87, 'shroom', 0.6, 0.6],
    [0.9, 'pebbles', 0.7, 0.8],
    [0.95, 'rock', 0.9, 0.9],
    [0.975, 'stump', 0.8, 0.5],
    [1, 'fallenLog', 0.8, 0.5],
];

/** Encombrant ou solide : jamais sur le chemin ni aux abords des montées ; le reste peut border la sente. */
const BULKY = new Set(['sapling', 'shrub', 'nettle', 'fern', 'stump', 'fallenLog', 'branches', 'shroom', 'rock']);

/** Un tronc couché a besoin de place : loin des bords, rien à dégager sur sa longueur. */
function logFits(w: Woods, b: Solid, x: number, z: number, alongZ: boolean) {
    const ox = alongZ ? 0 : 3;
    const oz = alongZ ? 3 : 0;
    return edgeOf(b, x, z) > 3 && !w.clear(x + ox, z + oz) && !w.clear(x - ox, z - oz);
}

/** Le couvre-sol et le sous-bois : une plante par case de 1,6 (en moyenne), prairies plus fleuries par endroits. */
function ground(w: Woods, b: Solid) {
    const cell = 1.6;
    for (let x = b.x + 0.4; x < b.x + b.w - 0.4; x += cell)
        for (let z = b.z + 0.4; z < b.z + b.d - 0.4; z += cell) {
            const px = x + w.random() * cell;
            const pz = z + w.random() * cell;
            if (edgeOf(b, px, pz) < 0.4 || w.path(px, pz)) continue;
            const meadow = vnoise(px * 0.12 + 7, pz * 0.12);
            let r = w.random();
            if (meadow > 0.6 && r > 0.27) r = 0.27 + (r - 0.27) * 0.38; // prairie : herbes, fleurs, litière
            const [, type, min, spread] = GROUND.find(([p]) => r < p) ?? GROUND[GROUND.length - 1]!;
            if (BULKY.has(type) && w.clear(px, pz)) continue;
            const rot = type === 'fallenLog' ? (w.random() < 0.5 ? 0 : Math.PI / 2) : w.random() * Math.PI * 2;
            if (type === 'fallenLog' && !logFits(w, b, px, pz, rot !== 0)) continue;
            w.add({ type, x: px, y: top(b), z: pz, scale: min + w.random() * spread, rot });
        }
}

/** Le long de la sente : une bordure de touffes et de fleurs (sans rien sur la sente). */
function pathBorder(w: Woods, b: Solid) {
    for (let x = b.x + 0.5; x < b.x + b.w - 0.5; x += 0.9)
        for (const side of [-1, 1]) {
            const z = Math.sin(x * 0.11) * 0.6 + side * (1.25 + w.random() * 0.9);
            if (!inside(b, x, z, -0.4) || w.path(x, z)) continue;
            const type = w.random() < 0.55 ? 'tufts' : 'flowers';
            w.add({ type, x, y: top(b), z, scale: 0.55 + w.random() * 0.45, rot: w.random() * Math.PI * 2 });
        }
}

// ——— Rives et falaises ———

/**
 * Les rives : le long des bords des terres basses, du côté de l'eau, des blocs à demi immergés, des galets, des
 * roseaux, des racines qui sortent de la berge, et des herbes hautes qui débordent (la ligne du rivage se casse).
 */
function shores(w: Woods, b: Solid) {
    if (top(b) > w.water + 2.5 || b.kind === 'cliff') return;
    const step = 0.8;
    const sides: [number, number, number, number, number][] = [];
    for (let x = b.x + 0.6; x < b.x + b.w - 0.6; x += step)
        sides.push([x, b.z, 0, -1, Math.PI], [x, b.z + b.d, 0, 1, 0]);
    for (let z = b.z + 0.6; z < b.z + b.d - 0.6; z += step)
        sides.push([b.x, z, -1, 0, -Math.PI / 2], [b.x + b.w, z, 1, 0, Math.PI / 2]);
    for (const [ex, ez, nx, nz, rot] of sides) {
        const x = ex + (nz !== 0 ? (w.random() - 0.5) * step : 0);
        const z = ez + (nx !== 0 ? (w.random() - 0.5) * step : 0);
        if (covered(w.solids, b, x + nx * 0.8, top(b), z + nz * 0.8)) continue;
        shoreSpot(w, x, z, nx, nz, top(b), rot);
    }
}

function shoreSpot(w: Woods, x: number, z: number, nx: number, nz: number, y: number, rot: number) {
    const out = (k: number) => ({ x: x + nx * k, z: z + nz * k });
    const free = !w.clear(x + nx * 1.5, z + nz * 1.5) && !w.clear(x, z);
    const r = w.random();
    // Dans l'eau, devant la berge : blocs (hors des zones libres), roseaux (jamais devant la sente), racines, galets.
    if (free && r < 0.06)
        w.add({ type: 'boulder', ...out(0.5), y: w.water, scale: 0.9 + w.random() * 0.9, rot: w.random() * 6 });
    else if (r < 0.5 && !w.path(x, z))
        w.add({
            type: 'reeds',
            ...out(0.45 + w.random() * 0.4),
            y: w.water + 0.25,
            rot: w.random() * 6,
            scale: 0.8 + w.random() * 0.5,
        });
    else if (r < 0.62) w.add({ type: 'bankRoots', x, y, z, rot });
    else if (r < 0.82)
        w.add({ type: 'pebbles', ...out(0.3), y: w.water + 0.05, scale: 1 + w.random(), rot: w.random() * 6 });
    // Toujours une lisière d'herbes hautes au bord du dessus (casse la ligne droite du rivage), sauf sur la sente.
    const lip = out(-0.3);
    if (!w.path(lip.x, lip.z)) w.add({ type: 'tufts', ...lip, y, scale: 0.9 + w.random() * 0.5, rot: w.random() * 6 });
}

/** Les faces d'une falaise à l'air libre (pas collées à une autre terre), échantillonnées tous les `step`. */
function faces(w: Woods, b: Solid, step: number, visit: (x: number, z: number, nx: number, nz: number) => void) {
    const y = top(b) - 1;
    const run = (len: number, at: (t: number) => [number, number, number, number]) => {
        for (let t = step / 2; t < len; t += step) {
            const [x, z, nx, nz] = at(Math.min(len - 0.3, Math.max(0.3, t + (w.random() - 0.5) * step * 0.6)));
            if (covered(w.solids, b, x + nx * 0.6, y, z + nz * 0.6)) continue;
            visit(x, z, nx, nz);
        }
    };
    run(b.w, (t) => [b.x + t, b.z, 0, -1]);
    run(b.w, (t) => [b.x + t, b.z + b.d, 0, 1]);
    run(b.d, (t) => [b.x, b.z + t, -1, 0]);
    run(b.d, (t) => [b.x + b.w, b.z + t, 1, 0]);
}

/** Les falaises : lierre et mousse qui pendent, touffes dans les fissures, racines, pans de roche en saillie. */
function cliffs(w: Woods, b: Solid) {
    const foot = Math.max(b.y, w.water);
    const face = top(b) - foot;
    if (b.kind !== 'cliff' || face < 3) return;
    faces(w, b, 1.5, (x, z, nx, nz) => {
        const rot = Math.atan2(nx, nz);
        if (w.bareWall(x + nx * 0.5, top(b), z + nz * 0.5)) return;
        const r = w.random();
        if (r < 0.48) w.add({ type: 'ivy', x, y: top(b), z, rot, h: Math.min(face, 1.5 + w.random() * face * 0.7) });
        else if (r < 0.64) w.add({ type: 'hangMoss', x, y: top(b), z, rot, h: 0.8 + w.random() * 1.8 });
        else if (r < 0.72) w.add({ type: 'wallRoots', x, y: top(b), z, rot, h: 1 + w.random() * 2 });
        const tufts = Math.floor(w.random() * 3);
        for (let i = 0; i < tufts; i += 1) {
            const y = top(b) - 0.6 - w.random() * (face - 1);
            w.add({ type: 'cliffTuft', x, y, z, rot, scale: 0.7 + w.random() * 0.6 });
        }
        // Lisière du dessus : herbes hautes qui débordent (casse l'arête droite).
        const lx = x - nx * 0.3;
        const lz = z - nz * 0.3;
        if (!w.path(lx, lz)) w.add({ type: 'tufts', x: lx, y: top(b), z: lz, scale: 1 + w.random() * 0.5, rot });
        if (w.random() < 0.08 && !w.clear(x + nx * 2, z + nz * 2)) outcrop(w, b, x, z, nx, nz);
    });
}

/** Un pan de roche numérisé, à moitié pris dans la paroi, posé sur l'eau ou le sol au pied. */
function outcrop(w: Woods, b: Solid, x: number, z: number, nx: number, nz: number) {
    w.add({
        type: 'outcrop',
        x: x + nx * 0.2,
        y: Math.max(b.y, w.water - 0.4),
        z: z + nz * 0.2,
        scale: 0.8 + w.random() * 0.8,
        rot: Math.round(w.random() * 4) * (Math.PI / 2),
    });
}

/**
 * Sème toute la forêt et renvoie les boîtes de collision de ce qui est solide. Une boîte qui empiéterait sur une zone
 * à garder libre (chemin, montées, trajectoires) fait renoncer à l'objet.
 */
export function plantWoods(w: Woods): Solid[] {
    const boxes: Solid[] = [];
    const add = (d: Decor) => {
        const box = solidOf(d);
        // Rien de solide sur une zone libre, ni dans un autre objet solide.
        if (box && (blocksPlay(w, box) || boxes.some((o) => touches(o, box)))) return;
        w.add(d);
        if (box) boxes.push(box);
    };
    const woods: Woods = { ...w, add };
    for (const b of lands(w.solids)) {
        trees(woods, b);
        ground(woods, b);
        pathBorder(woods, b);
        shores(woods, b);
    }
    // Toutes les falaises, petites comprises (îlots, corniches) : leurs parois s'habillent.
    for (const b of w.solids) if (b.kind === 'cliff' && !b.live) cliffs(woods, b);
    return boxes;
}

/** Deux boîtes se chevauchent-elles au sol (avec une marge de 0,2) ? */
const touches = (a: Solid, b: Solid) =>
    a.x < b.x + b.w + 0.2 && b.x < a.x + a.w + 0.2 && a.z < b.z + b.d + 0.2 && b.z < a.z + a.d + 0.2;

/** La boîte touche-t-elle une zone à garder libre (coins et milieu de chaque côté) ? */
function blocksPlay(w: Woods, b: Solid): boolean {
    for (const fx of [0, 0.5, 1])
        for (const fz of [0, 0.5, 1]) if (w.clear(b.x + b.w * fx, b.z + b.d * fz)) return true;
    return false;
}

/** La vie : papillons sur les prairies, libellules au ras de l'eau, près des rives. */
export function wildlife(w: Woods) {
    for (const b of lands(w.solids)) {
        const n = Math.max(1, Math.round((b.w * b.d) / 220));
        for (let i = 0; i < n; i += 1)
            w.add({ type: 'butterflies', x: b.x + w.random() * b.w, y: top(b) + 0.6, z: b.z + w.random() * b.d });
        if (top(b) < w.water + 2.5 && b.kind !== 'cliff')
            w.add({ type: 'dragonflies', x: b.x + b.w + 1.5, y: w.water + 0.6, z: b.z + w.random() * b.d });
    }
}
