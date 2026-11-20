// L'atlas du sous-bois (un canevas de 4 × 4 vignettes, fond transparent) : touffes d'herbe, graminées, fleurs des
// bois (marguerites, boutons d'or, jacinthes, compagnons roses, myosotis), feuilles mortes et brindilles vues de
// dessus, lierre, mousse qui pend, roseaux, touffes de falaise, coussins de mousse, trèfles. Et la texture des
// imposteurs de la forêt lointaine (un sapin et un feuillu peints, en deux moitiés).

import type * as THREE from 'three/webgpu';
import { bleedTexture } from './Foliage.ts';
import { seeded } from './NatureKit.ts';

/** Vignettes de l'atlas (indice = colonne + 4 × ligne). */
export const TILE = {
    grass: 0,
    seedGrass: 1,
    daisy: 2,
    buttercup: 3,
    bluebell: 4,
    campion: 5,
    litter: 6,
    twigs: 7,
    ivy: 8,
    hangMoss: 9,
    reeds: 10,
    cliffTuft: 11,
    moss: 12,
    clover: 13,
    forgetMeNot: 14,
    litter2: 15,
} as const;

const T = 256;
type Ctx = CanvasRenderingContext2D;
const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;

/** Un brin courbe, du pied (x, y) vers le haut, de hauteur `h`, penché de `lean`. */
function blade(ctx: Ctx, x: number, y: number, h: number, lean: number, width: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - width, y);
    ctx.quadraticCurveTo(x - width * 0.5 + lean * 0.4, y - h * 0.6, x + lean, y - h);
    ctx.quadraticCurveTo(x + width * 0.5 + lean * 0.4, y - h * 0.6, x + width, y);
    ctx.fill();
}

function grassTile(ctx: Ctx, rnd: () => number, count: number, tall: number, dry: number) {
    for (let i = 0; i < count; i += 1) {
        const x = T * (0.15 + rnd() * 0.7);
        const h = T * (0.35 + rnd() * tall);
        const g = 120 + rnd() * 80;
        const isDry = rnd() < dry;
        const c = isDry ? rgb(170 + rnd() * 40, 160 + rnd() * 30, 90) : rgb(g * 0.55, g, g * 0.38);
        blade(ctx, x, T, h, (rnd() - 0.5) * T * 0.35, 2 + rnd() * 3, c);
    }
}

function seedHeads(ctx: Ctx, rnd: () => number) {
    grassTile(ctx, rnd, 40, 0.5, 0.4);
    for (let i = 0; i < 9; i += 1) {
        const x = T * (0.2 + rnd() * 0.6);
        const top = T * (0.08 + rnd() * 0.2);
        ctx.strokeStyle = rgb(150, 150, 90);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, T);
        ctx.quadraticCurveTo(x + 6, T * 0.5, x + (rnd() - 0.5) * 20, top);
        ctx.stroke();
        for (let k = 0; k < 7; k += 1) {
            ctx.fillStyle = rgb(200 + rnd() * 30, 185 + rnd() * 20, 120);
            ctx.beginPath();
            ctx.ellipse(x + (rnd() - 0.5) * 8, top + k * 5, 2.5, 5, (rnd() - 0.5) * 0.8, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

/** Une fleur à `petals` pétales vue de trois quarts. */
function bloom(ctx: Ctx, x: number, y: number, r: number, petals: number, petal: string, heart: string) {
    ctx.fillStyle = petal;
    for (let k = 0; k < petals; k += 1) {
        const a = (k / petals) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.35, r * 0.55, r * 0.28, a, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.fillStyle = heart;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
}

function flowerTile(ctx: Ctx, rnd: () => number, petal: () => string, heart: string, size: number, petals: number) {
    grassTile(ctx, rnd, 14, 0.25, 0);
    for (let i = 0; i < 7; i += 1) {
        const x = T * (0.18 + rnd() * 0.64);
        const y = T * (0.15 + rnd() * 0.45);
        ctx.strokeStyle = rgb(70, 120, 50);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + (rnd() - 0.5) * 20, T);
        ctx.quadraticCurveTo(x, (T + y) / 2, x, y);
        ctx.stroke();
        bloom(ctx, x, y, size * (0.8 + rnd() * 0.4), petals, petal(), heart);
    }
}

function bluebells(ctx: Ctx, rnd: () => number) {
    grassTile(ctx, rnd, 16, 0.3, 0);
    for (let i = 0; i < 5; i += 1) {
        const x = T * (0.2 + rnd() * 0.5);
        ctx.strokeStyle = rgb(60, 110, 50);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, T);
        ctx.quadraticCurveTo(x, T * 0.2, x + T * 0.18, T * 0.25);
        ctx.stroke();
        for (let k = 0; k < 5; k += 1) {
            const t = 0.3 + k * 0.14;
            const bx = x + T * 0.18 * t;
            const by = T * (0.18 + t * 0.12);
            ctx.fillStyle = rgb(110 + rnd() * 30, 100 + rnd() * 30, 210 + rnd() * 30);
            ctx.beginPath();
            ctx.ellipse(bx, by + 10, 6, 10, 0.2, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

/** Feuilles mortes (ou brindilles) vues de dessus. */
function litterTile(ctx: Ctx, rnd: () => number, palette: [number, number, number][]) {
    for (let i = 0; i < 46; i += 1) {
        const [r, g, b] = palette[Math.floor(rnd() * palette.length)]!;
        const k = 0.75 + rnd() * 0.4;
        ctx.save();
        ctx.translate(T * (0.1 + rnd() * 0.8), T * (0.1 + rnd() * 0.8));
        ctx.rotate(rnd() * Math.PI * 2);
        const len = 16 + rnd() * 18;
        ctx.fillStyle = rgb(r * k, g * k, b * k);
        ctx.beginPath();
        ctx.moveTo(0, -len / 2);
        ctx.quadraticCurveTo(len * 0.4, 0, 0, len / 2);
        ctx.quadraticCurveTo(-len * 0.4, 0, 0, -len / 2);
        ctx.fill();
        ctx.strokeStyle = rgb(r * 0.6, g * 0.55, b * 0.5, 0.7);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -len / 2);
        ctx.lineTo(0, len / 2 + 3);
        ctx.stroke();
        ctx.restore();
    }
}

function twigTile(ctx: Ctx, rnd: () => number) {
    for (let i = 0; i < 26; i += 1) {
        const x = T * rnd();
        const y = T * rnd();
        const a = rnd() * Math.PI;
        const len = 20 + rnd() * 70;
        ctx.strokeStyle = rgb(80 + rnd() * 40, 60 + rnd() * 25, 40);
        ctx.lineWidth = 1.5 + rnd() * 2.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        ctx.stroke();
    }
    litterTile(ctx, rnd, [
        [120, 80, 40],
        [150, 110, 60],
    ]);
}

/** Lierre : deux tiges qui descendent, garnies de feuilles en cœur sombres et luisantes. */
function ivyTile(ctx: Ctx, rnd: () => number) {
    for (let s = 0; s < 3; s += 1) {
        const x0 = T * (0.2 + s * 0.3);
        for (let y = 0; y < T; y += 12) {
            const x = x0 + Math.sin(y * 0.05 + s) * 14;
            ctx.save();
            ctx.translate(x + (rnd() - 0.5) * 30, y);
            ctx.rotate((rnd() - 0.5) * 1.6);
            const g = 120 + rnd() * 80;
            ctx.fillStyle = rgb(g * 0.5, g, g * 0.42);
            const r = 9 + rnd() * 9;
            ctx.beginPath();
            ctx.moveTo(0, r);
            ctx.bezierCurveTo(-r * 1.4, 0, -r * 0.6, -r * 1.2, 0, -r * 0.4);
            ctx.bezierCurveTo(r * 0.6, -r * 1.2, r * 1.4, 0, 0, r);
            ctx.fill();
            ctx.restore();
        }
    }
}

function hangMossTile(ctx: Ctx, rnd: () => number) {
    for (let i = 0; i < 60; i += 1) {
        const x = T * (0.1 + rnd() * 0.8);
        const len = T * (0.3 + rnd() * 0.7);
        ctx.strokeStyle = rgb(120 + rnd() * 40, 140 + rnd() * 40, 90, 0.85);
        ctx.lineWidth = 1 + rnd() * 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + 8, len * 0.3, x - 8, len * 0.6, x + (rnd() - 0.5) * 12, len);
        ctx.stroke();
    }
}

function reedTile(ctx: Ctx, rnd: () => number) {
    for (let i = 0; i < 18; i += 1)
        blade(
            ctx,
            T * (0.2 + rnd() * 0.6),
            T,
            T * (0.6 + rnd() * 0.38),
            (rnd() - 0.5) * 40,
            3,
            rgb(90, 130 + rnd() * 40, 60)
        );
    for (let i = 0; i < 4; i += 1) {
        const x = T * (0.3 + rnd() * 0.4);
        const y = T * (0.06 + rnd() * 0.15);
        ctx.strokeStyle = rgb(90, 110, 60);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, T);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.fillStyle = rgb(95, 60, 35);
        ctx.beginPath();
        ctx.ellipse(x, y + 22, 5, 18, 0, 0, Math.PI * 2);
        ctx.fill();
    }
}

function mossTile(ctx: Ctx, rnd: () => number, clover: boolean) {
    for (let i = 0; i < (clover ? 70 : 160); i += 1) {
        const x = T * (0.5 + (rnd() - 0.5) * 0.85 * Math.sqrt(rnd()));
        const y = T * (0.5 + (rnd() - 0.5) * 0.85 * Math.sqrt(rnd()));
        const g = 110 + rnd() * 90;
        ctx.fillStyle = rgb(g * 0.55, g, g * 0.35);
        if (!clover) {
            ctx.beginPath();
            ctx.arc(x, y, 3 + rnd() * 6, 0, Math.PI * 2);
            ctx.fill();
            continue;
        }
        for (let k = 0; k < 3; k += 1) {
            const a = (k / 3) * Math.PI * 2 + rnd();
            ctx.beginPath();
            ctx.ellipse(x + Math.cos(a) * 6, y + Math.sin(a) * 6, 6, 5, a, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function drawTile(ctx: Ctx, tile: number, rnd: () => number) {
    const pick = (list: string[]) => () => list[Math.floor(rnd() * list.length)]!;
    const fallen: [number, number, number][] = [
        [150, 95, 45],
        [180, 120, 50],
        [200, 140, 60],
        [120, 70, 40],
        [160, 150, 70],
    ];
    const draw: Record<number, () => void> = {
        [TILE.grass]: () => grassTile(ctx, rnd, 60, 0.45, 0.12),
        [TILE.seedGrass]: () => seedHeads(ctx, rnd),
        [TILE.daisy]: () => flowerTile(ctx, rnd, pick(['#f8f6ee', '#fffaf0']), '#f2c230', 13, 9),
        [TILE.buttercup]: () => flowerTile(ctx, rnd, pick(['#ffd21f', '#f8c400']), '#e0a000', 9, 5),
        [TILE.bluebell]: () => bluebells(ctx, rnd),
        [TILE.campion]: () => flowerTile(ctx, rnd, pick(['#ee6aa0', '#f48ab4', '#d84f88']), '#f4d0e0', 10, 5),
        [TILE.litter]: () => litterTile(ctx, rnd, fallen),
        [TILE.twigs]: () => twigTile(ctx, rnd),
        [TILE.ivy]: () => ivyTile(ctx, rnd),
        [TILE.hangMoss]: () => hangMossTile(ctx, rnd),
        [TILE.reeds]: () => reedTile(ctx, rnd),
        [TILE.cliffTuft]: () => grassTile(ctx, rnd, 50, 0.5, 0.3),
        [TILE.moss]: () => mossTile(ctx, rnd, false),
        [TILE.clover]: () => mossTile(ctx, rnd, true),
        [TILE.forgetMeNot]: () => flowerTile(ctx, rnd, pick(['#7fb4ff', '#9cc6ff']), '#ffe070', 6, 5),
        [TILE.litter2]: () => litterTile(ctx, rnd, [...fallen, [90, 110, 50], [110, 120, 60]]),
    };
    draw[tile]?.();
}

/** L'atlas du sous-bois (1024², 4 × 4 vignettes), peint une fois. */
export function undergrowthAtlas(): THREE.DataTexture {
    const c = document.createElement('canvas');
    c.width = c.height = T * 4;
    const ctx = c.getContext('2d') as Ctx;
    for (let i = 0; i < 16; i += 1) {
        ctx.save();
        ctx.translate((i % 4) * T, Math.floor(i / 4) * T);
        ctx.beginPath();
        ctx.rect(0, 0, T, T);
        ctx.clip();
        drawTile(ctx, i, seeded(i * 101 + 7));
        ctx.restore();
    }
    return bleedTexture(c);
}

/** Silhouette d'un arbre lointain : un sapin (moitié gauche) ou un feuillu (moitié droite), peints de rameaux. */
export function impostorTexture(): THREE.DataTexture {
    const w = 512;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d') as Ctx;
    const rnd = seeded(5);
    const sprig = (x: number, y: number, r: number, g: number) => {
        ctx.fillStyle = rgb(g * 0.42, g, g * 0.55);
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.55, (rnd() - 0.5) * 0.8, 0, Math.PI * 2);
        ctx.fill();
    };
    ctx.fillStyle = rgb(70, 50, 35);
    ctx.fillRect(w * 0.25 - 4, h * 0.6, 8, h * 0.4);
    ctx.fillRect(w * 0.75 - 6, h * 0.55, 12, h * 0.45);
    // Sapin : étages en triangle, rameaux plus sombres en bas.
    for (let i = 0; i < 900; i += 1) {
        const t = rnd();
        const y = h * (0.04 + t * 0.86);
        const half = w * 0.23 * t * (0.8 + rnd() * 0.3);
        sprig(w * 0.25 + (rnd() - 0.5) * 2 * half, y, 7 + rnd() * 6, 70 + (1 - t) * 70 + rnd() * 30);
    }
    // Feuillu : couronne en nuage de rameaux, plus claire en haut.
    for (let i = 0; i < 1100; i += 1) {
        const a = rnd() * Math.PI * 2;
        const r = Math.sqrt(rnd());
        const x = w * 0.75 + Math.cos(a) * r * w * 0.22;
        const y = h * 0.36 + Math.sin(a) * r * h * 0.3;
        sprig(x, y, 8 + rnd() * 7, 80 + (1 - (y / h) * 1.5) * 60 + rnd() * 40);
    }
    return bleedTexture(c);
}
