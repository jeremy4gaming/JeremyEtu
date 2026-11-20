// Les arbres du Bois des Sources : feuillus (tronc à contreforts, racines, branches maîtresses qui portent chacune un
// bouquet de cartes de feuilles), bouleaux, sapins (verticilles de branches d'aiguilles qui retombent, plus courtes vers
// la cime), arbres morts, jeunes arbres, l'arbre géant, et la forêt lointaine en imposteurs (cartes croisées à
// silhouette peinte). Aucune forme pleine n'est visible : les couronnes ne sont faites que de cartes texturées.
// Les boîtes de collision des troncs sont dans Woodland.ts (mêmes rayons).

import * as THREE from 'three/webgpu';
import { canopy, CardWriter } from './Foliage.ts';
import { at, hex, limb, piece, seeded, trunk, type Bins } from './NatureKit.ts';
import type { Decor } from './Room.ts';

const BARK = [hex('#4a3020'), hex('#7a5536')] as const;
const LEAVES = [hex('#21451d'), hex('#7fb04a')] as const;
const LEAVES_WARM = [hex('#3a5c1c'), hex('#b8c050')] as const;
const LEAVES_BIRCH = [hex('#355f22'), hex('#a8d060')] as const;
const NEEDLES = [hex('#14301f'), hex('#4f8a50')] as const;

/** Racines qui sortent du pied et plongent dans le sol (basses : on marche par-dessus), autour de (x, y, z). */
function roots(bins: Bins, x: number, y: number, z: number, r: number, count: number, seed: number) {
    const rnd = seeded(seed);
    for (let i = 0; i < count; i += 1) {
        const a = (i / count) * Math.PI * 2 + rnd() * 0.6;
        const reach = r * (2.2 + rnd() * 1.4);
        const from = new THREE.Vector3(
            x + Math.cos(a) * r * 0.6,
            y + Math.min(0.3, r * 0.8),
            z + Math.sin(a) * r * 0.6
        );
        const to = new THREE.Vector3(x + Math.cos(a) * reach, y - 0.15, z + Math.sin(a) * reach);
        bins.wood.push(
            piece(limb(from, to, Math.min(0.2, r * 0.4), r * 0.08, -0.1), BARK[0], BARK[1], 0, new THREE.Matrix4())
        );
    }
}

/** Feuillu : tronc, racines, 5 à 7 branches maîtresses portant chacune un bouquet de feuilles, et la cime. */
function tree(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const h = 4.2 * s;
    const rnd = seeded(d.x * 13 + d.z * 7);
    const [low, high] = rnd() > 0.72 ? LEAVES_WARM : LEAVES;
    bins.wood.push(
        piece(trunk(h * 0.9, 0.28 * s, (rnd() - 0.5) * 0.3), BARK[0], BARK[1], 0.03, at(d.x, d.y, d.z, d.rot))
    );
    roots(bins, d.x, d.y, d.z, 0.28 * s, 5, d.x + d.z);
    const limbs = 5 + Math.floor(rnd() * 3);
    for (let i = 0; i <= limbs; i += 1) {
        const crown = i === limbs;
        const a = (d.rot ?? 0) + (i / limbs) * Math.PI * 2 + rnd() * 0.5;
        const y0 = d.y + h * (0.5 + rnd() * 0.3);
        const reach = crown ? 0.2 : s * (1.2 + rnd() * 0.9);
        const tip = new THREE.Vector3(
            d.x + Math.cos(a) * reach,
            crown ? d.y + h * 1.1 : y0 + s * (0.9 + rnd() * 0.8),
            d.z + Math.sin(a) * reach
        );
        if (!crown)
            bins.wood.push(
                piece(
                    limb(new THREE.Vector3(d.x, y0, d.z), tip, 0.11 * s, 0.035 * s),
                    BARK[0],
                    BARK[1],
                    0.05,
                    new THREE.Matrix4()
                )
            );
        const r = s * (crown ? 1.55 : 1.05 + rnd() * 0.45);
        const shape = { r, count: Math.round(105 * r * r), card: 0.55 };
        bins.cards.push(canopy(tip.x, tip.y + r * 0.2, tip.z, shape, low, high, d.x * 31 + i));
    }
}

/** Bouleau : fût clair et fin, petites couronnes légères en grappe le long du haut du fût. */
function birch(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const h = 5 * s;
    const rnd = seeded(d.x * 5 + d.z * 17);
    bins.birch.push(
        piece(
            trunk(h, 0.15 * s, (rnd() - 0.5) * 0.4, 14, 0.4),
            hex('#d8d4c8'),
            hex('#f0ece0'),
            0.03,
            at(d.x, d.y, d.z),
            0,
            true
        )
    );
    for (let i = 0; i < 6; i += 1) {
        const a = (d.rot ?? 0) + i * 2.4;
        const y = d.y + h * (0.5 + i * 0.085);
        const reach = s * (0.5 + rnd() * 0.6);
        const tip = new THREE.Vector3(d.x + Math.cos(a) * reach, y + 0.6 * s, d.z + Math.sin(a) * reach);
        bins.wood.push(
            piece(
                limb(new THREE.Vector3(d.x, y, d.z), tip, 0.05 * s, 0.015 * s, 0.2, 6),
                BARK[0],
                BARK[1],
                0.05,
                new THREE.Matrix4()
            )
        );
        const r = s * (0.7 + rnd() * 0.35);
        const shape = { r, ry: r * 1.1, count: Math.round(90 * r * r), card: 0.5 };
        bins.cards.push(canopy(tip.x, tip.y, tip.z, shape, LEAVES_BIRCH[0], LEAVES_BIRCH[1], d.z * 19 + i));
    }
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const shade = new THREE.Color();

/**
 * Une branche de sapin en carte : de la base (sur le tronc) vers le bout, dans la direction `a` (rad), longue de
 * `reach`, large de `width`, roulée de `roll` autour de son axe, qui retombe vers le bout (`droop`). Trois segments
 * (la courbe), normales vers le haut et l'extérieur (lumière douce en volume).
 */
function frond(
    out: CardWriter,
    base: THREE.Vector3,
    a: number,
    reach: number,
    width: number,
    roll: number,
    droop: number,
    color: THREE.Color
) {
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new THREE.Vector3(-dir.z, 0, dir.x).applyAxisAngle(dir, roll);
    tmpN.copy(dir).multiplyScalar(0.5).add(UP).normalize();
    const segments = 3;
    const point = (t: number, u: number, o: THREE.Vector3) =>
        o
            .copy(base)
            .addScaledVector(dir, reach * t)
            .addScaledVector(UP, -droop * reach * t * t)
            .addScaledVector(side, (u - 0.5) * width);
    for (let k = 0; k < segments; k += 1) {
        const t0 = k / segments;
        const t1 = (k + 1) / segments;
        for (const [u, t] of [
            [0, t0],
            [1, t0],
            [1, t1],
            [0, t0],
            [1, t1],
            [0, t1],
        ] as const) {
            shade.copy(color).multiplyScalar(0.8 + t * 0.35);
            out.vertex(point(t, u, tmpA), tmpN, u, t, shade, 0.15 + t * 0.85);
        }
    }
}

/** Sapin : tronc droit et verticilles de branches d'aiguilles qui retombent, plus courtes vers la pointe. */
function pine(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const h = 5.2 * s;
    const rnd = seeded(d.x * 3 + d.z * 11);
    bins.wood.push(piece(trunk(h, 0.2 * s, 0, 12, 0.5), BARK[0], BARK[1], 0, at(d.x, d.y, d.z)));
    roots(bins, d.x, d.y, d.z, 0.2 * s, 4, d.z * 3);
    const out = new CardWriter();
    const tiers = 10;
    for (let i = 0; i < tiers; i += 1) {
        const t = i / (tiers - 1);
        const y = d.y + 1.1 * s + t * (h - 1.5 * s);
        const reach = (1.9 - t * 1.55) * s * (0.9 + rnd() * 0.2);
        const count = 7 - Math.floor(t * 3);
        for (let k = 0; k < count; k += 1) {
            const a = (d.rot ?? 0) + (k / count) * Math.PI * 2 + i * 0.7 + (rnd() - 0.5) * 0.4;
            const base = tmpB.set(d.x, y, d.z);
            const c = NEEDLES[0].clone().lerp(NEEDLES[1], 0.35 + t * 0.4 + (rnd() - 0.5) * 0.2);
            frond(out, base, a, reach, reach * 0.75, (rnd() - 0.5) * 0.5, 0.35 + rnd() * 0.15, c);
            // Une seconde carte, plus courte et roulée : le volume de la branche (pas de plat vu de côté).
            frond(
                out,
                base,
                a + 0.25,
                reach * 0.75,
                reach * 0.55,
                0.9 + rnd() * 0.3,
                0.3,
                c.clone().multiplyScalar(0.8)
            );
        }
    }
    // La flèche : deux cartes dressées.
    for (let k = 0; k < 2; k += 1)
        frond(
            out,
            tmpB.set(d.x, d.y + h - 0.3 * s, d.z),
            (d.rot ?? 0) + k * 1.57,
            0.6 * s,
            0.4 * s,
            0,
            -1.4,
            NEEDLES[1]
        );
    bins.needles.push(out.geometry());
}

/** Arbre mort : fût cassé, écorce grise, branches nues qui se divisent. */
function deadTree(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const h = 3.6 * s;
    const rnd = seeded(d.x * 3 + d.z);
    const grey = [hex('#3a2c22'), hex('#6a5a48')] as const;
    bins.wood.push(piece(trunk(h, 0.26 * s, (rnd() - 0.5) * 0.5), grey[0], grey[1], 0, at(d.x, d.y, d.z)));
    roots(bins, d.x, d.y, d.z, 0.26 * s, 5, d.x);
    for (let i = 0; i < 5; i += 1) {
        const a = (d.rot ?? 0) + i * 1.9;
        const from = new THREE.Vector3(d.x, d.y + h * (0.45 + i * 0.1), d.z);
        const tip = from
            .clone()
            .add(new THREE.Vector3(Math.cos(a) * s * 1.4, s * (0.5 + rnd()), Math.sin(a) * s * 1.4));
        bins.wood.push(piece(limb(from, tip, 0.08 * s, 0.025 * s, 0.25), grey[0], grey[1], 0, new THREE.Matrix4()));
        const twig = tip
            .clone()
            .add(new THREE.Vector3(Math.cos(a + 0.8) * 0.6 * s, 0.4 * s, Math.sin(a + 0.8) * 0.6 * s));
        const mid = from.clone().lerp(tip, 0.6);
        bins.wood.push(piece(limb(mid, twig, 0.03 * s, 0.01 * s, 0.2, 5), grey[0], grey[1], 0, new THREE.Matrix4()));
    }
}

/** Jeune arbre : tige fine (écorce claire), quelques rameaux et quatre bouquets serrés. */
function sapling(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const h = 1.9 * s;
    bins.plant.push(piece(trunk(h, 0.05 * s, 0.1, 8, 0.3), hex('#5a4a38'), hex('#8a7a5c'), 0.2, at(d.x, d.y, d.z)));
    for (let i = 0; i < 4; i += 1) {
        const a = (d.rot ?? 0) + i * 1.9;
        const r = 0.6 * s * (1 - i * 0.1);
        const shape = { r, count: Math.round(170 * r * r + 20), card: 0.55, tufts: 4 };
        const x = d.x + Math.cos(a) * 0.35 * s;
        const z = d.z + Math.sin(a) * 0.35 * s;
        const y = d.y + h * (0.55 + i * 0.14);
        bins.plant.push(
            piece(
                limb(new THREE.Vector3(d.x, y - 0.3 * s, d.z), new THREE.Vector3(x, y, z), 0.02 * s, 0.008 * s, 0.1, 5),
                hex('#5a4a38'),
                hex('#7a6a4c'),
                0.3,
                new THREE.Matrix4()
            )
        );
        bins.cards.push(canopy(x, y, z, shape, LEAVES[0], LEAVES[1], d.x * 7 + i));
    }
}

/**
 * L'arbre géant : un fût presque droit qui épouse sa boîte de collision (3 × 3), des racines basses, des branches
 * sous la couronne, une ceinture de feuillage autour d'elle (jamais dessus : on y marche).
 */
function giantTree(bins: Bins, d: Decor): void {
    const h = d.h ?? 15;
    bins.wood.push(piece(trunk(h, 1.55, 0.12, 40, 0.18), hex('#3d2818'), hex('#7a5536'), 0, at(d.x, d.y, d.z)));
    roots(bins, d.x, d.y, d.z, 1.2, 9, 5);
    const rnd = seeded(42);
    for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2;
        const ring = 3.6 + rnd() * 1.4;
        const x = d.x + Math.cos(a) * ring;
        const y = d.y + h - 1.4 + (i % 3) * 0.5;
        const z = d.z + Math.sin(a) * ring;
        const from = new THREE.Vector3(d.x + Math.cos(a) * 1.2, d.y + h - 3 - (i % 2), d.z + Math.sin(a) * 1.2);
        bins.wood.push(
            piece(
                limb(from, new THREE.Vector3(x, y, z), 0.35, 0.12, 0.15, 10),
                hex('#3d2818'),
                hex('#6a4a2e'),
                0,
                new THREE.Matrix4()
            )
        );
        bins.cards.push(canopy(x, y, z, { r: 2.3, ry: 1.5, count: 560, card: 0.5 }, LEAVES[0], LEAVES[1], i * 31));
    }
}

const QUAD = [
    [-1, 0, 0, 0],
    [1, 0, 1, 0],
    [1, 1, 1, 1],
    [-1, 0, 0, 0],
    [1, 1, 1, 1],
    [-1, 1, 0, 1],
] as const;

/** Imposteur de la forêt lointaine : trois cartes croisées à la silhouette peinte (sapin ou feuillu). */
function farTree(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const conifer = (d.rot ?? 0) % 1 < 0.55;
    const w = (conifer ? 2.6 : 4.2) * s;
    const h = (conifer ? 7 : 5.6) * s;
    const u0 = conifer ? 0 : 0.5;
    const tone = 0.7 + ((d.rot ?? 0) % 0.3);
    const out = new CardWriter();
    const color = new THREE.Color(tone, tone, tone);
    const p = new THREE.Vector3();
    for (let k = 0; k < 3; k += 1) {
        const a = (d.rot ?? 0) + (k * Math.PI) / 3;
        const cx = Math.cos(a) * w * 0.5;
        const cz = Math.sin(a) * w * 0.5;
        for (const [sx, sy, uu, vv] of QUAD)
            out.vertex(p.set(d.x + cx * sx, d.y + sy * h, d.z + cz * sx), UP, u0 + uu * 0.5, vv, color, 0);
    }
    bins.impostor.push(out.geometry());
}

export const TREE_BUILDERS: Record<string, (bins: Bins, d: Decor) => void> = {
    tree,
    birch,
    pine,
    deadTree,
    sapling,
    giantTree,
    farTree,
};
