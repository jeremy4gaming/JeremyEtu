// Feuillages en cartes : les textures (rameaux de feuilles nervurées, ou branches d'aiguilles de sapin, sur fond
// transparent ; couleurs prolongées sous la transparence pour que les mipmaps ne noircissent pas les bords) et les
// couronnes (cartes groupées en bouquets dans un volume, normales en volume). Aucune boule pleine au cœur : la densité
// des bouquets, plus sombres vers l'intérieur, suffit à boucher la vue.

import * as THREE from 'three/webgpu';
import { seeded } from './NatureKit.ts';

type Ctx = CanvasRenderingContext2D;

/** Une feuille ovale nervurée, de longueur `len`, au point courant du canevas (orienté). */
function drawLeaf(ctx: Ctx, len: number, shade: number, warm: number) {
    const w = len * 0.42;
    const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    const r = (k: number) => Math.round(Math.min(255, k));
    g.addColorStop(0, `rgb(${r((120 + warm * 60) * shade)},${r(175 * shade)},${r(95 * shade)})`);
    g.addColorStop(0.5, `rgb(${r((165 + warm * 60) * shade)},${r(215 * shade)},${r(130 * shade)})`);
    g.addColorStop(1, `rgb(${r((140 + warm * 60) * shade)},${r(195 * shade)},${r(110 * shade)})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(w, -len * 0.45, 0, -len);
    ctx.quadraticCurveTo(-w, -len * 0.45, 0, 0);
    ctx.fill();
    ctx.strokeStyle = `rgba(70,95,45,${0.35 + shade * 0.2})`;
    ctx.lineWidth = Math.max(1, len * 0.03);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -len * 0.92);
    for (let k = 1; k < 4; k += 1) {
        const y = -len * k * 0.22;
        ctx.moveTo(0, y);
        ctx.lineTo(w * 0.45, y - len * 0.1);
        ctx.moveTo(0, y);
        ctx.lineTo(-w * 0.45, y - len * 0.1);
    }
    ctx.stroke();
}

/** Un rameau : une tige courbe garnie de feuilles alternées, une feuille au bout. */
function drawSprig(ctx: Ctx, size: number, rnd: () => number) {
    const len = size * (0.32 + rnd() * 0.18);
    ctx.save();
    ctx.translate(size * (0.2 + rnd() * 0.6), size * (0.55 + rnd() * 0.4));
    ctx.rotate(-Math.PI / 2 + (rnd() - 0.5) * 2.2);
    ctx.strokeStyle = '#5b4a30';
    ctx.lineWidth = size * 0.008;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, 0);
    ctx.stroke();
    for (let i = 0; i < 9; i += 1) {
        const t = 0.08 + (i / 9) * 0.92;
        ctx.save();
        ctx.translate(len * t, 0);
        ctx.rotate((i % 2 === 0 ? 1 : -1) * 0.85 + Math.PI / 2 + (rnd() - 0.5) * 0.4);
        drawLeaf(ctx, size * (0.1 + rnd() * 0.05) * (1.1 - t * 0.35), 0.7 + rnd() * 0.35, rnd() * 0.4);
        ctx.restore();
    }
    ctx.translate(len, 0);
    ctx.rotate(Math.PI / 2);
    drawLeaf(ctx, size * 0.12, 0.95, 0.2);
    ctx.restore();
}

/** Des aiguilles le long d'un rameau (de `x0, y0` à `x1, y1`), de part et d'autre, inclinées vers le bout. */
function needles(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, length: number, rnd: () => number) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const a = Math.atan2(dy, dx);
    const count = Math.round(len / 2.2);
    for (let i = 0; i < count; i += 1) {
        const t = i / count;
        const px = x0 + dx * t;
        const py = y0 + dy * t;
        for (const side of [-1, 1]) {
            const b = a + side * (0.75 + rnd() * 0.35);
            const l = length * (0.75 + rnd() * 0.4) * (1 - t * 0.35);
            const g = 140 + rnd() * 70;
            ctx.strokeStyle = `rgb(${Math.round(g * 0.55)},${Math.round(g)},${Math.round(g * 0.62)})`;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(b) * l, py + Math.sin(b) * l);
            ctx.stroke();
        }
    }
}

/**
 * Une branche de sapin vue de dessus, du bas de la carte (la base, sur le tronc) vers le haut (le bout) : un axe, des
 * rameaux latéraux alternés, tous couverts d'aiguilles.
 */
function drawFrond(ctx: Ctx, size: number, rnd: () => number) {
    const cx = size / 2;
    ctx.lineCap = 'round';
    ctx.lineWidth = size * 0.006;
    for (let i = 0; i < 11; i += 1) {
        const t = 0.06 + i * 0.085;
        const y = size * (1 - t);
        const side = i % 2 === 0 ? 1 : -1;
        const reach = size * 0.42 * (1 - t * 0.7) * (0.8 + rnd() * 0.3);
        const ex = cx + side * reach;
        const ey = y - reach * 0.55;
        ctx.strokeStyle = '#4a3b28';
        ctx.beginPath();
        ctx.moveTo(cx, y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.lineWidth = size * 0.004;
        needles(ctx, cx, y, ex, ey, size * 0.05, rnd);
        ctx.lineWidth = size * 0.006;
    }
    ctx.strokeStyle = '#4a3b28';
    ctx.lineWidth = size * 0.01;
    ctx.beginPath();
    ctx.moveTo(cx, size);
    ctx.lineTo(cx, size * 0.04);
    ctx.stroke();
    ctx.lineWidth = size * 0.004;
    needles(ctx, cx, size, cx, size * 0.03, size * 0.055, rnd);
}

/**
 * Canevas → texture : là où c'est transparent, la couleur moyenne des feuilles (les mipmaps ne foncent pas les bords),
 * transparence intacte.
 */
export function bleedTexture(canvas: HTMLCanvasElement): THREE.DataTexture {
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d') as Ctx;
    const d = ctx.getImageData(0, 0, width, height).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < d.length; i += 4)
        if (d[i + 3]! > 200) {
            r += d[i]!;
            g += d[i + 1]!;
            b += d[i + 2]!;
            n += 1;
        }
    const mean = [r, g, b].map((v) => v / Math.max(1, n));
    // Les pixels du canevas, retournés (la première ligne de la texture est le bas de l'image) ; sous la transparence,
    // la couleur moyenne (un canevas, lui, la perdrait : il garde ses couleurs prémultipliées).
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            const i = (y * width + x) * 4;
            const o = ((height - 1 - y) * width + x) * 4;
            const a = d[i + 3]! / 255;
            for (let k = 0; k < 3; k += 1) data[o + k] = Math.round(d[i + k]! * a + mean[k]! * (1 - a));
            data[o + 3] = d[i + 3]!;
        }
    const t = new THREE.DataTexture(data, width, height);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
}

/** Texture de feuillage : rameaux de feuilles nervurées, ou branche d'aiguilles (`needle`). */
export function foliageTexture(kind: 'leaf' | 'needle'): THREE.DataTexture {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d') as Ctx;
    const rnd = seeded(kind === 'needle' ? 31 : 17);
    if (kind === 'needle') drawFrond(ctx, size, rnd);
    else for (let i = 0; i < 7; i += 1) drawSprig(ctx, size, rnd);
    return bleedTexture(c);
}

export interface CanopyShape {
    /** Rayon horizontal et vertical du volume. */
    r: number;
    ry?: number;
    /** Nombre de cartes. */
    count: number;
    /** Taille d'une carte (en proportion de `r`). */
    card?: number;
    /** Bouquets : nombre de petits groupes dans le volume (0 : semis uniforme). */
    tufts?: number;
}

const CORNERS = [
    [-0.5, -0.5, 0, 0],
    [0.5, -0.5, 1, 0],
    [0.5, 0.5, 1, 1],
    [-0.5, -0.5, 0, 0],
    [0.5, 0.5, 1, 1],
    [-0.5, 0.5, 0, 1],
] as const;

/** Des cartes en cours d'écriture : positions, normales, coordonnées de texture, couleurs, souplesse. */
export class CardWriter {
    readonly pos: number[] = [];
    readonly nor: number[] = [];
    readonly uv: number[] = [];
    readonly col: number[] = [];
    readonly sway: number[] = [];

    /** Un sommet. */
    vertex(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: THREE.Color, sway: number) {
        this.pos.push(p.x, p.y, p.z);
        this.nor.push(n.x, n.y, n.z);
        this.uv.push(u, v);
        this.col.push(c.r, c.g, c.b);
        this.sway.push(sway);
    }

    geometry(): THREE.BufferGeometry {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        g.setAttribute('sway', new THREE.Float32BufferAttribute(this.sway, 1));
        return g;
    }
}

const q = new THREE.Quaternion();
const e = new THREE.Euler();
const w = new THREE.Vector3();
const n = new THREE.Vector3();
const c = new THREE.Color();

/**
 * Une couronne de feuilles : `count` cartes groupées en bouquets dans un ellipsoïde ; leurs normales partent du centre
 * (lumière douce, en volume). Couleur : plus sombre dessous et au cœur, plus claire au sommet ; souplesse croissante
 * vers l'extérieur (le vent).
 */
export function canopy(
    cx: number,
    cy: number,
    cz: number,
    shape: CanopyShape,
    low: THREE.Color,
    high: THREE.Color,
    seed: number
): THREE.BufferGeometry {
    const { r, count } = shape;
    const ry = shape.ry ?? r * 0.8;
    const rnd = seeded(seed);
    const tufts = Array.from({ length: shape.tufts ?? 7 }, () => {
        const u = rnd() * Math.PI * 2;
        const v = Math.acos(1.6 * rnd() - 0.75);
        return new THREE.Vector3(Math.sin(v) * Math.cos(u) * 0.6, Math.cos(v) * 0.6, Math.sin(v) * Math.sin(u) * 0.6);
    });
    const out = new CardWriter();
    const unit = new THREE.Vector3();
    for (let i = 0; i < count; i += 1) {
        // Point d'un bouquet (ou de tout le volume), tiré vers l'extérieur.
        const u = rnd() * Math.PI * 2;
        const v = Math.acos(2 * rnd() - 1);
        unit.set(Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u));
        if (tufts.length) unit.multiplyScalar(0.4 + rnd() * 0.22).add(tufts[i % tufts.length]!);
        else unit.multiplyScalar(0.55 + 0.45 * Math.sqrt(rnd()));
        const depth = Math.min(1, unit.length());
        const size = r * (shape.card ?? 0.5) * (0.75 + rnd() * 0.5);
        e.set(rnd() * Math.PI, rnd() * Math.PI * 2, rnd() * Math.PI);
        q.setFromEuler(e);
        n.copy(unit).normalize();
        const t = THREE.MathUtils.clamp(0.3 + unit.y * 0.45 + depth * 0.3 + (rnd() - 0.5) * 0.3, 0, 1);
        c.copy(low).lerp(high, t);
        for (const [x, y, uu, vv] of CORNERS) {
            w.set(x * size, y * size, 0).applyQuaternion(q);
            w.set(cx + unit.x * r + w.x, cy + unit.y * ry + w.y, cz + unit.z * r + w.z);
            out.vertex(w, n, uu, vv, c, 0.2 + depth * 0.6);
        }
    }
    return out.geometry();
}
