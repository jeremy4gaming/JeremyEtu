// Les objets modelés du Bois des Sources (formes tournées et subdivisées, normales lisses, matières PBR) :
// champignons des bois en grappes, troncs couchés, galets, racines de berge et de falaise, l'arche de pierres de la
// Source et sa vasque, le panneau de bois, la rive lointaine et les collines boisées de l'horizon. Les boîtes de
// collision (troncs couchés, arche, panneau) sont dans Woodland.ts, aux mêmes mesures.

import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { at, hex, limb, pebble, piece, seeded, trunk, type Bins } from './NatureKit.ts';
import type { Decor } from './Room.ts';
import { noise } from './Terrain.ts';
import { fallenLogSize, STUMP } from './Woodland.ts';

/** Profil tourné d'un chapeau de champignon (dessous à lamelles, bord enroulé, dôme). */
function capProfile(r: number, h: number): THREE.Vector2[] {
    const pts: THREE.Vector2[] = [new THREE.Vector2(r * 0.12, h * 0.2), new THREE.Vector2(r * 0.96, h * 0.02)];
    for (let i = 0; i <= 12; i += 1) {
        const a = (i / 12) * (Math.PI / 2);
        pts.push(new THREE.Vector2(Math.cos(a) * r * (1 + Math.sin(a * 2) * 0.04), h * 0.08 + Math.sin(a) * h));
    }
    pts.push(new THREE.Vector2(0, h * 1.08));
    return pts;
}

const SHROOMS: [string, string, string][] = [
    // [chapeau sombre, chapeau clair, pied]
    ['#6a4024', '#a8743e', '#e8dcc4'],
    ['#8a5a2a', '#c99a54', '#efe4cc'],
    ['#7a2a1a', '#c0503a', '#f2ead8'],
    ['#5a4a3a', '#9a8a6a', '#ddd2bc'],
];

/** Une grappe de champignons des bois : pieds courbes, chapeaux tournés ; quelques grappes luisent doucement. */
function shroom(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const rnd = seeded(d.x * 9 + d.z * 5);
    const [dark, light, foot] = SHROOMS[Math.floor(rnd() * SHROOMS.length)]!;
    const glow = rnd() < 0.18;
    const count = 3 + Math.floor(rnd() * 5);
    for (let i = 0; i < count; i += 1) {
        const a = (d.rot ?? 0) + i * 2.4;
        const k = s * (0.5 + rnd() * 0.6) * (i === 0 ? 1.3 : 1);
        const x = d.x + Math.cos(a) * 0.16 * i * s;
        const z = d.z + Math.sin(a) * 0.16 * i * s;
        const h = 0.26 * k;
        const tip = new THREE.Vector3(x + (rnd() - 0.5) * 0.08, d.y + h, z + (rnd() - 0.5) * 0.08);
        const stem = limb(new THREE.Vector3(x, d.y - 0.02, z), tip, 0.035 * k, 0.026 * k, 0.1, 10);
        bins.plant.push(piece(stem, hex(foot), hex(foot), 0, new THREE.Matrix4()));
        const cap = new THREE.LatheGeometry(capProfile(0.14 * k, 0.085 * k), 24);
        const m = at(tip.x, tip.y - 0.015 * k, tip.z, a);
        if (glow) bins.glow.push(piece(cap, hex('#3fa88c'), hex('#a8f0d4'), 0, m));
        else bins.plant.push(piece(cap, hex('#d8c8a8'), hex(dark).lerp(hex(light), rnd()), 0, m, 0.25));
    }
}

/** Tronc couché (selon x, ou selon z si `rot` ≈ π/2) : écorce PBR, bouts sciés à cernes, chicots de branches. */
function fallenLog(bins: Bins, d: Decor): void {
    const { len, r } = fallenLogSize(d.scale ?? 1);
    const rot = Math.abs(Math.sin(d.rot ?? 0)) > 0.7 ? Math.PI / 2 : 0;
    const place = at(d.x, d.y, d.z, rot);
    const from = new THREE.Vector3(-len / 2, r * 0.82, 0);
    const to = new THREE.Vector3(len / 2, r * 0.82, 0);
    bins.wood.push(piece(limb(from, to, r, r * 0.88, 0.02, 18), hex('#4a3826'), hex('#6a5038'), 0, place));
    // Les deux bouts sciés.
    sawn(bins, r, from, 'x', place);
    sawn(bins, r * 0.88, to, 'x', place);
    const rnd = seeded(d.x);
    for (let i = 0; i < 3; i += 1) {
        const x = (rnd() - 0.5) * len * 0.7;
        const a = new THREE.Vector3(x, r * 1.4, 0);
        const b = a.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.6, 0.35 + rnd() * 0.35, (rnd() - 0.5) * 0.8));
        bins.wood.push(piece(limb(a, b, 0.07, 0.02), hex('#4a3826'), hex('#6a5038'), 0, place));
    }
}

/** Un disque de bois coupé (cernes concentriques), de rayon `r`, en (0, y, 0) du repère `place`, regardant `facing`. */
function sawn(bins: Bins, r: number, centre: THREE.Vector3, facing: 'up' | 'x', place: THREE.Matrix4) {
    const disc = new THREE.CircleGeometry(r * 0.97, 32, 2);
    if (facing === 'up') disc.rotateX(-Math.PI / 2);
    else disc.rotateY(centre.x < 0 ? -Math.PI / 2 : Math.PI / 2);
    disc.translate(centre.x, centre.y, centre.z);
    const g = piece(disc, hex('#c9a273'), hex('#c9a273'), 0, place);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const c = centre.clone().applyMatrix4(place);
    for (let i = 0; i < p.count; i += 1) {
        const k = Math.hypot(p.getX(i) - c.x, p.getY(i) - c.y, p.getZ(i) - c.z) / r;
        const ring = 0.8 + Math.sin(k * 22) * 0.08 - k * 0.2 - (k > 0.9 ? 0.3 : 0);
        col.setXYZ(i, 0.78 * ring, 0.6 * ring, 0.42 * ring);
    }
    bins.plant.push(g);
}

/** Souche : un fût court à contreforts et racines, la coupe à cernes (mesures de Woodland.STUMP). */
function stump(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const r = STUMP.r * s;
    const h = STUMP.h * s;
    const place = at(d.x, d.y, d.z, d.rot);
    bins.wood.push(
        piece(trunk(h + 0.1, r, 0, 24, 0.7, 0.92), hex('#3f2c1e'), hex('#6a5038'), 0, at(d.x, d.y - 0.1, d.z, d.rot))
    );
    sawn(bins, r * 0.93, new THREE.Vector3(0, h - 0.005, 0), 'up', place);
    const rnd = seeded(d.x * 5 + d.z);
    for (let i = 0; i < 4; i += 1) {
        const a = (d.rot ?? 0) + i * 1.6 + rnd() * 0.5;
        const from = new THREE.Vector3(d.x + Math.cos(a) * r * 0.7, d.y + 0.18 * s, d.z + Math.sin(a) * r * 0.7);
        const to = new THREE.Vector3(d.x + Math.cos(a) * r * 2.4, d.y - 0.12, d.z + Math.sin(a) * r * 2.4);
        bins.wood.push(
            piece(limb(from, to, 0.12 * s, 0.03 * s, -0.1), hex('#3f2c1e'), hex('#5a4430'), 0, new THREE.Matrix4())
        );
    }
}

/** Des galets ronds (4 à 7), à demi enfoncés, autour de (x, y, z). */
function pebbles(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const rnd = seeded(d.x * 7 + d.z * 3);
    const count = 4 + Math.floor(rnd() * 4);
    for (let i = 0; i < count; i += 1) {
        const a = rnd() * Math.PI * 2;
        const r = 0.06 + rnd() * 0.14 * s;
        const dist = rnd() * 0.5 * s;
        const g = pebble(r, i + d.x, 0.55 + rnd() * 0.2);
        bins.rock.push(
            piece(
                g,
                hex('#6f7a6c'),
                hex('#a7ad98'),
                0,
                at(d.x + Math.cos(a) * dist, d.y + r * 0.15, d.z + Math.sin(a) * dist, rnd() * 6)
            )
        );
    }
}

/** Racines qui sortent du bord (`rot` : vers l'extérieur) et plongent : berge (dans l'eau) ou falaise (le long de la paroi). */
function roots(bins: Bins, d: Decor, drop: number, spread: number): void {
    const rnd = seeded(d.x * 3 + d.z);
    const out = new THREE.Vector3(Math.sin(d.rot ?? 0), 0, Math.cos(d.rot ?? 0));
    const side = new THREE.Vector3(out.z, 0, -out.x);
    for (let i = 0; i < 3; i += 1) {
        const from = new THREE.Vector3(d.x, d.y - 0.05, d.z)
            .addScaledVector(side, (rnd() - 0.5) * spread)
            .addScaledVector(out, -0.3);
        const to = from
            .clone()
            .addScaledVector(out, 0.35 + rnd() * 0.4)
            .addScaledVector(side, (rnd() - 0.5) * 0.6)
            .add(new THREE.Vector3(0, -drop * (0.6 + rnd() * 0.4), 0));
        bins.wood.push(
            piece(limb(from, to, 0.08, 0.025, 0.25), hex('#3a2a1c'), hex('#5a4430'), 0, new THREE.Matrix4())
        );
    }
}

/** Une pierre taillée et usée : boîte arrondie bosselée (normales lisses), pour l'arche. */
function stone(w: number, h: number, d: number, seed: number): THREE.BufferGeometry {
    const g = new RoundedBoxGeometry(w, h, d, 4, Math.min(w, h, d) * 0.22);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const k = 1 + (noise(p.getX(i) * 4 + seed, p.getY(i) * 4 + p.getZ(i) * 3) - 0.5) * 0.1;
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g;
}

/** L'arche de la Source : deux piliers de pierres empilées, un arc de claveaux, des runes qui luisent, la vasque. */
function arch(bins: Bins, d: Decor): void {
    const grey = [hex('#6f7a70'), hex('#a4b0a0')] as const;
    for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i += 1) {
            const h = 0.92;
            const m = at(d.x, d.y + h / 2 + i * h, d.z + side * 2.2, (i % 2) * 0.12 - 0.06);
            bins.rock.push(
                piece(stone(0.94 - i * 0.03, h - 0.04, 0.94 - i * 0.03, side * 10 + i), grey[0], grey[1], 0, m)
            );
        }
        const rune = new RoundedBoxGeometry(0.04, 0.55, 0.26, 2, 0.015);
        bins.glow.push(piece(rune, hex('#7fe8ff'), hex('#c8f6ff'), 0, at(d.x - 0.47, d.y + 2.4, d.z + side * 2.2)));
    }
    for (let i = 0; i < 11; i += 1) {
        const a = Math.PI * (1 - i / 10);
        const m = new THREE.Matrix4().compose(
            new THREE.Vector3(d.x, d.y + 4.6 + Math.sin(a) * 1.25, d.z + Math.cos(a) * 2.25),
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a + Math.PI / 2),
            new THREE.Vector3(1, 1, 1)
        );
        bins.rock.push(piece(stone(0.95, 0.6, 0.75, i * 3), grey[0], grey[1], 0, m));
    }
    // La Source : une vasque de pierre tournée, l'eau lumineuse.
    // Profil arrondi (courbe passant par les points clés) : lèvre roulée, aucune arête vive.
    const bowl = new THREE.SplineCurve(
        [
            [0, 0],
            [1.45, 0],
            [1.56, 0.2],
            [1.5, 0.44],
            [1.32, 0.5],
            [1.2, 0.36],
            [0, 0.35],
        ].map(([x, y]) => new THREE.Vector2(x, y))
    ).getPoints(40);
    bins.rock.push(piece(new THREE.LatheGeometry(bowl, 64), grey[0], grey[1], 0, at(d.x + 3, d.y, d.z)));
    const pool = new THREE.CircleGeometry(1.22, 48);
    pool.rotateX(-Math.PI / 2);
    pool.translate(0, 0.42, 0);
    bins.glow.push(piece(pool, hex('#6fe0ff'), hex('#bff4ff'), 0, at(d.x + 3, d.y, d.z)));
}

/** Panneau : un poteau rond, une planche aux arêtes arrondies. */
function sign(bins: Bins, d: Decor): void {
    const post = limb(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0, 1.22, 0), 0.075, 0.065, 0, 12);
    bins.wood.push(piece(post, hex('#5a3a22'), hex('#7a5232'), 0, at(d.x, d.y, d.z, d.rot)));
    // Planche sciée, grisée par les intempéries (fibres le long de sa longueur : UV gardées).
    const board = new RoundedBoxGeometry(0.95, 0.46, 0.07, 4, 0.025);
    board.translate(0, 1.0, 0.08);
    bins.planks.push(piece(board, hex('#7a6448'), hex('#9c8462'), 0, at(d.x, d.y, d.z, d.rot), 0.1, true));
}

/** La rive lointaine : un anneau de terre basse (ellipse de demi-axes w, d) qui ferme le lac sous la forêt. */
function farBank(bins: Bins, d: Decor): void {
    const g = new THREE.RingGeometry(1, 6, 160, 6);
    g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const x = p.getX(i);
        const z = p.getZ(i);
        const r = Math.hypot(x, z);
        p.setY(i, Math.min(1, (r - 1) * 8) * (0.9 + noise(x * 4, z * 4) * 1.2) - 0.4);
    }
    g.computeVertexNormals();
    const m = new THREE.Matrix4().compose(
        new THREE.Vector3(d.x, d.y, d.z),
        new THREE.Quaternion(),
        new THREE.Vector3(d.w ?? 140, 1, d.d ?? 90)
    );
    bins.far.push(piece(g, hex('#26402c'), hex('#3d5a34'), 0, m));
}

/** Les collines de l'horizon (anneau elliptique de demi-axes 215 × 150 autour de x = 100) : hauteur du sol en (x, z). */
export function hillHeight(x: number, z: number): number {
    const dx = (x - 100) / 215;
    const dz = z / 150;
    const r = Math.hypot(dx, dz);
    const a = Math.atan2(dz, dx);
    const rise = THREE.MathUtils.smoothstep(r, 0.86, 1.2);
    return rise * (6 + noise(a * 6 + 3, r * 2) * 16 + noise(a * 19, r * 5) * 4);
}

/** Les collines boisées de l'horizon, que la brume pâlit ; les imposteurs de la forêt lointaine s'y posent. */
function farHills(bins: Bins, d: Decor): void {
    const g = new THREE.RingGeometry(0.82, 1.9, 220, 14);
    g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const x = d.x + p.getX(i) * (d.w ?? 215);
        const z = d.z + p.getZ(i) * (d.d ?? 150);
        p.setXYZ(i, x, d.y + hillHeight(x, z) - 0.6, z);
    }
    g.computeVertexNormals();
    bins.far.push(piece(g, hex('#1f3a2a'), hex('#35583a'), 0, new THREE.Matrix4(), 0.4));
}

export const CRAFTED: Record<string, (bins: Bins, d: Decor) => void> = {
    shroom,
    stump,
    fallenLog,
    pebbles,
    bankRoots: (bins, d) => roots(bins, d, 1.1, 1.2),
    wallRoots: (bins, d) => roots(bins, d, d.h ?? 2, 0.8),
    arch,
    sign,
    farBank,
    farHills,
};
