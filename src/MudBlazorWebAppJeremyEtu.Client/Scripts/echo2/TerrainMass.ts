// Formes des masses de terrain (sans matière) : bruit de valeur déterministe, contour en rectangle à coins arrondis,
// et la masse elle-même (dessus plat exactement à la hauteur de la collision, anneaux de flanc qui descendent).
// Utilisé par Terrain.ts (habillage des boîtes de collision) et par la végétation (bruit).

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Solid } from './Room.ts';

/** Bruit de valeur 2D lissé, déterministe (pas de dépendance). */
function hash(x: number, y: number): number {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
}
export function noise(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const fbm = (x: number, y: number) =>
    noise(x, y) * 0.6 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.1;

export interface Palette {
    moss: THREE.Color;
    mossDark: THREE.Color;
    rim: THREE.Color;
    side: THREE.Color;
    deep: THREE.Color;
}

/**
 * Point du contour d'un rectangle à coins arrondis (rayon `r`, en cases : le dessus épouse la boîte de collision à
 * quelques centièmes près, sauf dans ses coins), de demi-tailles (hw, hd), à la fraction `t` du tour (0 : côté +x,
 * puis vers +z). Les points sont répartis selon la longueur : les grands côtés ont autant de détail que les coins.
 */
function contour(t: number, hw: number, hd: number, r: number): [number, number] {
    const rr = Math.max(1e-3, Math.min(r, hw * 0.98, hd * 0.98));
    const sx = hw - rr;
    const sz = hd - rr;
    const arc = (Math.PI / 2) * rr;
    const perimeter = 4 * sx + 4 * sz + 4 * arc;
    let u = ((((t % 1) + 1) % 1) * perimeter + sz) % perimeter;
    // Quatre côtés droits et quatre quarts de cercle, dans le sens trigonométrique depuis (hw, -sz).
    const parts: [number, (k: number) => [number, number]][] = [
        [2 * sz, (k) => [hw, -sz + k]],
        [arc, (k) => [sx + Math.cos(k / rr) * rr, sz + Math.sin(k / rr) * rr]],
        [2 * sx, (k) => [sx - k, hd]],
        [arc, (k) => [-sx - Math.sin(k / rr) * rr, sz + Math.cos(k / rr) * rr]],
        [2 * sz, (k) => [-hw, sz - k]],
        [arc, (k) => [-sx - Math.cos(k / rr) * rr, -sz - Math.sin(k / rr) * rr]],
        [2 * sx, (k) => [-sx + k, -hd]],
        [arc, (k) => [sx + Math.sin(k / rr) * rr, -sz - Math.cos(k / rr) * rr]],
    ];
    for (const [len, at] of parts) {
        if (u <= len) return at(u);
        u -= len;
    }
    return [hw, -sz];
}

export interface Ring {
    y: number;
    scale: number;
    /** Débord (cases, absolu) : la lèvre d'herbe, quelques centimètres au plus. */
    grow?: number;
    /** Bosses (cases) ajoutées vers l'extérieur ou l'intérieur. */
    bump: number;
    color: (depth: number, n: number) => THREE.Color;
}

/**
 * Une masse : un dessus plat (rectangle à coins arrondis de rayon `round`), puis des anneaux de flanc qui descendent.
 * Le dessus coïncide avec le dessus de la boîte ; les flancs ne débordent que de la lèvre d'herbe (`grow`), et leurs
 * bosses rentrent dans la boîte (Brin, collé à une paroi, ne s'y enfonce pas).
 */
export function mass(b: Solid, round: number, rings: Ring[], palette: Palette, seed: number): THREE.BufferGeometry {
    const cx = b.x + b.w / 2;
    const cz = b.z + b.d / 2;
    const hw = b.w / 2;
    const hd = b.d / 2;
    const top = b.y + b.h;
    const count = Math.max(24, Math.min(180, Math.round((b.w + b.d) * 3)));
    const positions: number[] = [];
    const colors: number[] = [];
    const push = (x: number, y: number, z: number, c: THREE.Color) => {
        positions.push(x, y, z);
        colors.push(c.r, c.g, c.b);
    };
    const moss = (x: number, z: number) =>
        palette.mossDark
            .clone()
            .lerp(palette.moss, THREE.MathUtils.smoothstep(fbm(x * 0.35 + seed, z * 0.35), 0.3, 0.7));

    // Dessus : anneaux concentriques plats (pour la variété de couleur), et le centre.
    const capScales = [1, 0.8, 0.55, 0.3];
    const capStart = 0;
    for (const k of capScales)
        for (let i = 0; i < count; i += 1) {
            const [x, z] = contour(i / count, hw * k, hd * k, round * k);
            push(cx + x, top, cz + z, moss(cx + x, cz + z));
        }
    const centre = positions.length / 3;
    push(cx, top, cz, moss(cx, cz));
    const index: number[] = [];
    const quad = (a: number, b2: number, c: number, d: number) => index.push(a, c, b2, b2, c, d);
    for (let r = 0; r < capScales.length - 1; r += 1)
        for (let i = 0; i < count; i += 1) {
            const j = (i + 1) % count;
            const o = capStart + r * count;
            quad(o + i, o + j, o + count + i, o + count + j);
        }
    const inner = capStart + (capScales.length - 1) * count;
    for (let i = 0; i < count; i += 1) index.push(inner + i, centre, inner + ((i + 1) % count));
    const cap = new THREE.BufferGeometry();
    cap.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    cap.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    cap.setIndex(index);
    cap.computeVertexNormals();
    // Le dessus est plat : normales vers le haut (pas d'arêtes sombres).
    const normal = cap.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < normal.count; i += 1) normal.setXYZ(i, 0, 1, 0);

    // Flancs : anneaux du bord du dessus vers le bas.
    const sidePos: number[] = [];
    const sideCol: number[] = [];
    const allRings: Ring[] = [{ y: top, scale: 1, bump: 0, color: () => palette.rim }, ...rings];
    for (const ring of allRings)
        for (let i = 0; i < count; i += 1) {
            const a = (i / count) * Math.PI * 2;
            const g = ring.grow ?? 0;
            const [x, z] = contour(i / count, hw * ring.scale + g, hd * ring.scale + g, round * ring.scale + g);
            const len = Math.hypot(x, z) || 1;
            const bumpy = -fbm(a * 3 + seed, ring.y * 0.45) * 1.3 * ring.bump;
            const px = cx + x + (x / len) * bumpy;
            const pz = cz + z + (z / len) * bumpy;
            const c = ring.color(top - ring.y, fbm(px * 0.6, ring.y * 0.6 + seed));
            sidePos.push(px, ring.y, pz);
            sideCol.push(c.r, c.g, c.b);
        }
    const sideIndex: number[] = [];
    for (let r = 0; r < allRings.length - 1; r += 1)
        for (let i = 0; i < count; i += 1) {
            const j = (i + 1) % count;
            const o = r * count;
            sideIndex.push(o + i, o + j, o + count + i, o + j, o + count + j, o + count + i);
        }
    const sides = new THREE.BufferGeometry();
    sides.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
    sides.setAttribute('color', new THREE.Float32BufferAttribute(sideCol, 3));
    sides.setIndex(sideIndex);
    sides.computeVertexNormals();
    return mergeGeometries([cap, sides])!;
}
