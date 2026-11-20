// Le sous-bois en cartes de l'atlas (Atlas.ts) : touffes d'herbes hautes, fleurs des bois, roseaux, litière de
// feuilles mortes et de brindilles à plat, coussins de mousse, lierre et mousse qui pendent des falaises, touffes
// dans les fissures, lianes de l'arbre géant. Chaque carte est écrite directement dans des tableaux (des milliers de
// cartes, un seul appel de dessin par tranche du niveau) ; normales vers le haut, pour une lumière douce de sous-bois.

import * as THREE from 'three/webgpu';
import { TILE } from './Atlas.ts';
import { hash2 } from './PropShapes.ts';
import type { Decor } from './Room.ts';

/** Des cartes en cours d'écriture (positions, normales, coordonnées dans l'atlas, couleurs, souplesse). */
export class Cards {
    readonly pos: number[] = [];
    readonly nor: number[] = [];
    readonly uv: number[] = [];
    readonly col: number[] = [];
    readonly sway: number[] = [];

    /**
     * Une carte : coin bas-gauche `o`, côtés `u` (largeur) et `v` (hauteur), vignette `tile`, teinte `shade`,
     * souplesse du haut `flex` (le bas reste fixe), normale `n`.
     */
    quad(o: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, tile: number, shade: number, flex: number, n = UP) {
        const u0 = (tile % 4) / 4 + 0.002;
        const v0 = 1 - (Math.floor(tile / 4) + 1) / 4 + 0.002;
        const s = 0.25 - 0.004;
        const corners = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
            [1, 1],
            [0, 1],
        ] as const;
        for (const [a, b] of corners) {
            this.pos.push(o.x + u.x * a + v.x * b, o.y + u.y * a + v.y * b, o.z + u.z * a + v.z * b);
            this.nor.push(n.x, n.y, n.z);
            this.uv.push(u0 + a * s, v0 + b * s);
            this.col.push(shade, shade, shade);
            this.sway.push(flex * b);
        }
    }

    geometry(): THREE.BufferGeometry | null {
        if (!this.pos.length) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        g.setAttribute('sway', new THREE.Float32BufferAttribute(this.sway, 1));
        return g;
    }
}

const UP = new THREE.Vector3(0, 1, 0);

/** Une touffe dressée : trois cartes croisées de la vignette `tile` (largeur `w`, hauteur `h`), le pied enfoncé. */
function clump(c: Cards, x: number, y: number, z: number, rot: number, w: number, h: number, tile: number, flex = 0.5) {
    const shade = 0.82 + hash2(x, z) * 0.3;
    for (let k = 0; k < 3; k += 1) {
        const a = rot + (k * Math.PI) / 3;
        const u = new THREE.Vector3(Math.cos(a) * w, 0, Math.sin(a) * w);
        const o = new THREE.Vector3(x - u.x / 2, y - 0.04, z - u.z / 2);
        c.quad(o, u, new THREE.Vector3(0, h, 0), tile, shade, flex);
    }
}

/** Une carte à plat sur le sol (litière, mousse), légèrement au-dessus pour ne pas scintiller. */
function flat(c: Cards, x: number, y: number, z: number, rot: number, size: number, tile: number, lift: number) {
    const u = new THREE.Vector3(Math.cos(rot) * size, 0, Math.sin(rot) * size);
    const v = new THREE.Vector3(-Math.sin(rot) * size, 0, Math.cos(rot) * size);
    const o = new THREE.Vector3(x, y + lift, z).addScaledVector(u, -0.5).addScaledVector(v, -0.5);
    c.quad(o, u, v, tile, 0.85 + hash2(z, x) * 0.25, 0);
}

const FLOWERS = [TILE.daisy, TILE.buttercup, TILE.bluebell, TILE.campion, TILE.forgetMeNot];

/** Taches de fleurs : une espèce par tache (selon le lieu), quelques touffes serrées. */
function flowers(c: Cards, d: Decor) {
    const s = d.scale ?? 1;
    const tile = FLOWERS[Math.floor(hash2(Math.floor(d.x / 6), Math.floor(d.z / 6)) * FLOWERS.length)]!;
    for (let i = 0; i < 4; i += 1) {
        const a = (d.rot ?? 0) + i * 1.7;
        const r = 0.15 + i * 0.22;
        clump(c, d.x + Math.cos(a) * r, d.y, d.z + Math.sin(a) * r, a, 0.6 * s, 0.5 * s, tile, 0.5);
    }
}

function tufts(c: Cards, d: Decor) {
    const s = d.scale ?? 1;
    const tile = hash2(d.x * 2, d.z) > 0.6 ? TILE.seedGrass : TILE.grass;
    clump(c, d.x, d.y, d.z, d.rot ?? 0, 0.9 * s, 0.75 * s, tile, 0.6);
    clump(c, d.x + 0.3 * s, d.y, d.z - 0.2 * s, (d.rot ?? 0) + 1, 0.7 * s, 0.55 * s, TILE.grass, 0.6);
}

function litter(c: Cards, d: Decor) {
    const s = d.scale ?? 1;
    const tile = hash2(d.x, d.z * 3) > 0.5 ? TILE.litter : TILE.litter2;
    flat(c, d.x, d.y, d.z, d.rot ?? 0, 1.6 * s, tile, 0.012 + hash2(d.z, d.x) * 0.01);
    if (hash2(d.x * 5, d.z) > 0.55) flat(c, d.x + 0.6, d.y, d.z + 0.4, (d.rot ?? 0) + 2, 1.1 * s, TILE.moss, 0.02);
    else flat(c, d.x - 0.5, d.y, d.z - 0.4, (d.rot ?? 0) + 1, 1 * s, TILE.clover, 0.025);
}

function twigs(c: Cards, d: Decor) {
    flat(c, d.x, d.y, d.z, d.rot ?? 0, 1.4 * (d.scale ?? 1), TILE.twigs, 0.018);
}

function reeds(c: Cards, d: Decor) {
    const s = d.scale ?? 1;
    for (let i = 0; i < 3; i += 1) {
        const a = (d.rot ?? 0) + i * 2.1;
        clump(c, d.x + Math.cos(a) * 0.35, d.y - 0.35, d.z + Math.sin(a) * 0.35, a, 0.9 * s, 1.5 * s, TILE.reeds, 0.7);
    }
}

/** Le repère d'une paroi : `out` (vers l'extérieur, selon `rot`) et `side` (le long de la paroi). */
function wall(rot: number) {
    const out = new THREE.Vector3(Math.sin(rot), 0, Math.cos(rot));
    return { out, side: new THREE.Vector3(out.z, 0, -out.x) };
}

/** Rideau de lierre (ou de mousse) plaqué contre une paroi, du haut sur `d.h` cases, en deux ou trois colonnes. */
function curtain(c: Cards, d: Decor, tile: number, width: number) {
    const { out, side } = wall(d.rot ?? 0);
    const len = d.h ?? 3;
    const columns = 2 + Math.floor(hash2(d.x, d.z) * 2);
    for (let k = 0; k < columns; k += 1) {
        const off = (k - (columns - 1) / 2) * width * 0.7 + (hash2(d.z, k) - 0.5) * 0.4;
        const drop = len * (0.55 + hash2(d.x + k, d.z) * 0.45);
        for (let y = 0; y < drop; y += width) {
            const h = Math.min(width, drop - y);
            const o = new THREE.Vector3(d.x, d.y + 0.15 - y - h, d.z)
                .addScaledVector(side, off - width / 2)
                .addScaledVector(out, 0.05 + k * 0.015);
            c.quad(
                o,
                side.clone().multiplyScalar(width),
                new THREE.Vector3(0, h, 0),
                tile,
                0.8 + hash2(y, k) * 0.3,
                0.04,
                out
            );
        }
    }
}

/** Touffe qui sort d'une fissure de la paroi : penchée vers l'extérieur. */
function cliffTuft(c: Cards, d: Decor) {
    const { out, side } = wall(d.rot ?? 0);
    const s = d.scale ?? 1;
    for (let k = 0; k < 2; k += 1) {
        const u = side.clone().multiplyScalar(0.8 * s);
        const v = out
            .clone()
            .multiplyScalar(0.45 * s)
            .add(new THREE.Vector3(0, 0.45 * s, 0));
        if (k === 1) v.y = -0.3 * s; // une moitié retombe
        const o = new THREE.Vector3(d.x, d.y, d.z).addScaledVector(u, -0.5).addScaledVector(out, 0.02);
        c.quad(o, u, v, TILE.cliffTuft, 0.9, 0.3, out);
    }
}

/** Lianes et mousse qui pendent de la couronne de l'arbre géant. */
function giantVines(c: Cards, d: Decor) {
    const h = d.h ?? 15;
    for (let i = 0; i < 14; i += 1) {
        const a = (i / 14) * Math.PI * 2 + 0.2;
        const r = 3.2 + hash2(i, 3) * 1.4;
        curtain(
            c,
            {
                type: 'ivy',
                x: d.x + Math.cos(a) * r,
                y: d.y + h - 1.4,
                z: d.z + Math.sin(a) * r,
                rot: a + Math.PI / 2,
                h: 2 + hash2(i, 9) * 2.5,
            },
            i % 3 === 0 ? TILE.hangMoss : TILE.ivy,
            0.7
        );
    }
}

const BUILDERS: Record<string, (c: Cards, d: Decor) => void> = {
    flowers,
    tufts,
    litter,
    twigs,
    reeds,
    ivy: (c, d) => curtain(c, d, TILE.ivy, 1),
    hangMoss: (c, d) => curtain(c, d, TILE.hangMoss, 0.9),
    cliffTuft,
    giantTree: giantVines,
};

/** Types qui ne sont que du couvre-sol (les préréglages bas en sèment moins). */
const FINE = new Set(['tufts', 'litter', 'twigs', 'flowers', 'cliffTuft']);

/**
 * Écrit les cartes du sous-bois par tranches de 40 cases (pour que la caméra ne dessine que ce qu'elle voit) : la
 * part « détail » (un couvre-sol sur deux) va à part, masquée en qualité basse ou moyenne.
 */
export function buildUndergrowth(decor: readonly Decor[]) {
    const chunks = new Map<string, Cards>();
    const get = (d: Decor, detail: boolean) => {
        const key = `${Math.floor(d.x / 40)}:${detail ? 1 : 0}`;
        let c = chunks.get(key);
        if (!c) chunks.set(key, (c = new Cards()));
        return c;
    };
    for (const d of decor) {
        const build = BUILDERS[d.type];
        if (!build) continue;
        const detail = FINE.has(d.type) && hash2(d.x * 7.3, d.z * 3.1) < 0.4;
        build(get(d, detail), d);
    }
    const base: THREE.BufferGeometry[] = [];
    const detail: THREE.BufferGeometry[] = [];
    for (const [key, c] of chunks) {
        const g = c.geometry();
        if (g) (key.endsWith(':1') ? detail : base).push(g);
    }
    return { base, detail };
}
