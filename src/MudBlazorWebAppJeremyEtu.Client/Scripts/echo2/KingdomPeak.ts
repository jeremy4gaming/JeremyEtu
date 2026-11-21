// Quartier 6 du Royaume des Sources : le Pic des Vents (ouest). La route taillée dans le flanc fait presque le tour de
// la montagne, de 24 jusqu'au Belvédère (70) ; de là, un escalier de corniches posées sur la paroi, ou un courant
// d'air, mène au sommet (~132), d'où l'on plane sur tout le royaume. Objectifs n° 54 à 61 et une quête.

import { PEAK_ROAD, peakRoadPoint, SITES } from './KingdomRelief.ts';
import { type Kit, type P3 } from './KingdomKit.ts';

export const PEAK_DISTRICT = 'Le Pic des Vents';

/** Le sommet : une plate-forme de 8 × 8 posée sur la pointe. */
function summit(k: Kit): number {
    const top = k.high(SITES.peak.x - 4, SITES.peak.x + 4, SITES.peak.z - 4, SITES.peak.z + 4) + 0.5;
    k.post(SITES.peak.x, SITES.peak.z, 8, 8, top);
    k.add('cairn', SITES.peak.x, top, SITES.peak.z, { scale: 2 });
    k.goal(
        'pic-sommet',
        'Le Sommet du Pic',
        'grande',
        [SITES.peak.x, top + 1.2, SITES.peak.z],
        'Du Belvédère, l’escalier de corniches de la paroi, ou le courant d’air.'
    );
    return top;
}

/**
 * L'escalier de la paroi : du Belvédère au sommet, des corniches de 3 × 3 qui tournent autour de la pointe, chacune 2
 * plus haut que la précédente et 4,2 plus loin, collée à la roche (son dessus juste au-dessus de la paroi) ; renvoie le
 * nombre de marches.
 */
function wallStair(k: Kit, top: number): number {
    const free = (r: number, a: number, y: number) => {
        const x = SITES.peak.x + Math.cos(a) * r;
        const z = SITES.peak.z + Math.sin(a) * r;
        return k.high(x - 1.5, x + 1.5, z - 1.5, z + 1.5) <= y - 0.3;
    };
    let a = Math.atan2(SITES.shelf.z - SITES.peak.z, SITES.shelf.x - SITES.peak.x);
    let count = 0;
    let prev = 0;
    for (let y = SITES.shelf.y + 2; y <= top - 1.9; y += 2) {
        let r = 4;
        while (r < 90 && !free(r, a, y)) r += 0.25;
        // Au plus 1,5 plus près du sommet que la précédente : l'escalier ne saute pas par-dessus un creux de la paroi.
        r = Math.max(r, prev - 1.5);
        const x = SITES.peak.x + Math.cos(a) * r;
        const z = SITES.peak.z + Math.sin(a) * r;
        k.slab(x, z, 3, 3, y);
        if (count % 3 === 1) k.shard(x, y + 0.7, z);
        count += 1;
        prev = r;
        a -= 2 * Math.asin(Math.min(1, 2.1 / Math.max(r, 2.2)));
    }
    return count;
}

/** La route : défi, niche sous le bord, fleurs des neiges, arche au-dessus de la route, cosse dorée du surplomb. */
function road(k: Kit): void {
    const dew: P3[] = [];
    for (let i = 0; i <= 12; i += 1) {
        const p = peakRoadPoint(0.08 + i * 0.022);
        dew.push([p.x, p.y + 0.9, p.z]);
    }
    const f = peakRoadPoint(0.06);
    const e = peakRoadPoint(0.36);
    k.trial(
        'pic-defi',
        'Le défi de la route',
        'defi',
        [f.x, f.y, f.z],
        24,
        dew,
        [e.x, e.y + 1.2, e.z],
        'La fleur au début de la route du Pic : la rosée le long de la route.'
    );
    // La niche : deux dalles sous le bord extérieur de la route (1,5 puis 3,5 sous elle), là où le flanc plonge.
    const spot = (t: number, off: number) => {
        const q = peakRoadPoint(t);
        return { x: q.x - q.inX * off, z: q.z - q.inZ * off, y: q.y };
    };
    const clear = (t: number, off: number, depth: number) => {
        const c = spot(t, off);
        return k.high(c.x - 1.5, c.x + 1.5, c.z - 1.5, c.z + 1.5) < c.y - depth - 0.3;
    };
    let u = 0.35;
    while (u < 0.9 && !(clear(u, 13.5, 3.5) && clear(u, 10.5, 1.5))) u += 0.01;
    const n = spot(u, 13.5);
    const m = spot(u, 10.5);
    k.slab(n.x, n.z, 3, 3, n.y - 3.5);
    k.slab(m.x, m.z, 3, 3, m.y - 1.5);
    k.drop(
        'pic-niche',
        'La niche de la route',
        'secret',
        n.x,
        n.y - 3.5,
        n.z,
        'À mi-route, au bord du vide : une corniche cachée sous la route.'
    );
    // L'arche de roche au-dessus de la route : deux piliers, un linteau 10 plus haut ; colonnes côté montagne.
    const a = peakRoadPoint(0.7);
    const side = (d: number): [number, number] => [a.x + a.inX * d, a.z + a.inZ * d];
    const [ix, iz] = side(-PEAK_ROAD.half - 2);
    const [ox, oz] = side(PEAK_ROAD.half + 2);
    k.post(ix, iz, 2.6, 2.6, a.y + 10);
    k.post(ox, oz, 2.6, 2.6, a.y + 10);
    k.box(
        Math.min(ix, ox) - 1.3,
        Math.max(ix, ox) + 1.3,
        Math.min(iz, oz) - 1.3,
        Math.max(iz, oz) + 1.3,
        a.y + 9,
        a.y + 10.6
    );
    for (let i = 0; i < 5; i += 1) {
        const c = peakRoadPoint(0.692 - (4 - i) * 0.011);
        k.post(c.x + c.inX * (PEAK_ROAD.half - 1.4), c.z + c.inZ * (PEAK_ROAD.half - 1.4), 2.4, 2.4, a.y + 0.6 + 2 * i);
    }
    k.drop(
        'pic-arche',
        'L’arche de roche',
        'passage',
        a.x,
        a.y + 10.6,
        a.z,
        'L’arche qui enjambe la route du Pic : des colonnes y montent.'
    );
    // Trois fleurs des neiges sur la route, pour l'ermite.
    for (const t of [0.3, 0.6, 0.88]) {
        const p = peakRoadPoint(t);
        k.item('fleur des neiges', p.x + p.inX * 2, p.y + 0.6, p.z + p.inZ * 2);
    }
    // Le surplomb : une dalle en toit sur le bas de la pente, la cosse dorée dessous.
    const sx = -160;
    const sz = 64;
    const sy = k.g(sx, sz);
    k.box(sx - 3, sx + 3, sz - 3, sz + 3, sy + 2.4, sy + 3.4);
    k.post(sx + 2.6, sz - 2.6, 0.8, 0.8, sy + 2.4, 'stone');
    k.post(sx - 2.6, sz + 2.6, 0.8, 0.8, sy + 2.4, 'stone');
    k.golden(
        'pic-surplomb',
        'La cosse dorée sous le surplomb',
        sx,
        sz,
        'Sous une dalle en surplomb, au pied du Pic.',
        sy
    );
}

/** La cheminée du Belvédère, le nid du vent (plané depuis le sommet), l'ermite. */
function heights(k: Kit): void {
    const cx = SITES.shelf.x + 8;
    const cz = SITES.shelf.z - 10;
    const y = k.g(cx, cz);
    k.box(cx - 2.5, cx - 1.5, cz - 2, cz + 2, y - 1, y + 14);
    k.box(cx + 1.5, cx + 2.5, cz - 2, cz + 2, y - 1, y + 14);
    k.box(cx + 2.5, cx + 7.5, cz - 2, cz + 2, y + 13, y + 14);
    for (const h of [3, 7, 11]) k.shard(cx, y + h, cz);
    k.drop(
        'pic-cheminee',
        'La cheminée du Pic',
        'maitrise',
        cx + 5,
        y + 14,
        cz,
        'Sur le Belvédère, deux parois face à face : sauter de l’une à l’autre.'
    );
    const nx = -180;
    const nz = 120;
    k.post(nx, nz, 4, 4, 70);
    k.add('needle', nx, k.g(nx, nz), nz, { h: 70 - k.g(nx, nz), w: 4 });
    k.drop(
        'pic-nid',
        'Le nid du vent',
        'maitrise',
        nx,
        70,
        nz,
        'Du sommet du Pic, planer jusqu’à l’aiguille de roche au sud-est.'
    );
    const bx = SITES.shelf.x + 8;
    const bz = SITES.shelf.z;
    k.post(bx, bz, 2, 2, k.g(bx, bz) + 1.5, 'stone');
    k.add('cairn', bx, k.g(bx, bz), bz);
    k.drop(
        'pic-belvedere',
        'Le cairn du Belvédère',
        'sommet',
        bx,
        k.g(bx, bz) + 1.5,
        bz,
        'Au bout de la route du Pic.'
    );
    k.dweller(
        {
            id: 'basalte',
            name: 'Ermite Basalte',
            species: 'galet',
            x: SITES.shelf.x + 6,
            y: k.g(SITES.shelf.x + 6, SITES.shelf.z - 6),
            z: SITES.shelf.z - 6,
            yaw: Math.PI / 2,
            lines: [
                'Le vent du Pic monte tout droit, là, contre la paroi.',
                'Plane dedans : il te portera jusqu’au sommet.',
            ],
            quest: {
                kind: 'bring',
                item: 'fleur des neiges',
                count: 3,
                what: 'trois fleurs des neiges de la route',
                ask: [
                    'Trois fleurs des neiges poussent au bord de la route.',
                    'Apporte-les-moi, mes genoux de pierre n’y vont plus.',
                ],
                wait: ['Au bord de la route, côté montagne.'],
                thanks: ['Elles sentent le froid d’en haut. Merci !'],
            },
        },
        'Les fleurs de l’Ermite',
        'L’ermite du Belvédère voudrait trois fleurs des neiges de la route.'
    );
}

export function buildPeak(k: Kit): void {
    k.p.districts.push({ name: PEAK_DISTRICT, x: -320, z: -60, w: 180, d: 220 });
    k.add('biome:pic', SITES.peak.x, 60, SITES.peak.z, { w: 120 });
    const top = summit(k);
    wallStair(k, top);
    road(k);
    heights(k);
    // Le courant d'air du Belvédère : planer dedans monte au-dessus du sommet.
    k.p.updrafts.push({
        x: SITES.shelf.x + 10,
        y: SITES.shelf.y,
        z: SITES.shelf.z + 10,
        radius: 4,
        height: top + 24 - SITES.shelf.y,
    });
    const start = peakRoadPoint(-0.1);
    k.lantern('Le départ de la route', start.x - start.inX * 1.5, start.z - start.inZ * 1.5, Math.PI * 1.5);
    k.lantern('Le Belvédère', SITES.shelf.x + 12, SITES.shelf.z, Math.PI * 1.5);
    k.lantern('Le Sommet', SITES.peak.x + 2, SITES.peak.z + 2, Math.PI / 2, top);
    k.foe(peakRoadPoint(0.2).x, peakRoadPoint(0.2).z, 'x', 2);
    k.foe(peakRoadPoint(0.55).x, peakRoadPoint(0.55).z, 'z', 2);
    for (const u of [0.12, 0.4, 0.78]) {
        const p = peakRoadPoint(u);
        k.husk(p.x + p.inX * 2.5, p.z + p.inZ * 2.5, 3);
    }
    for (let t = 0; t <= 0.95; t += 0.04) {
        const p = peakRoadPoint(t);
        k.shard(p.x - p.inX * 1.2, p.y + 0.6, p.z - p.inZ * 1.2);
    }
    k.trail(
        [
            [-8, 26],
            [-60, 30],
            [-110, 30],
            [start.x + 6, start.z],
        ],
        6
    );
}
