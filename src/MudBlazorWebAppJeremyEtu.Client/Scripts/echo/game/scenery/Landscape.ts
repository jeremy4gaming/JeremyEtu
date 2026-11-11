import type * as THREE from 'three/webgpu';
import type { Kit } from './Kit.ts';
import { Mesher } from './Mesher.ts';
import type { HillOptions, Layer, Rng } from './Types.ts';
import { mix, noise2, periodicNoise, sample, smooth, TAU } from './MathUtil.ts';
import { _c, _leafC, lerpC, scaleC } from './Color.ts';
import { required } from '../../../shared/required.ts';

// An additive light shaft between two points, soft on both sides.
export function shaft(
    b: Mesher,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    w0: number,
    w1: number,
    color: THREE.Color,
    a0: number,
    a1: number
): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l = Math.hypot(dx, dy);
    const px = -dy / l;
    const py = dx / l;
    b.grid(4, 8, (_i, _j, u, v, g) => {
        const w = mix(w0, w1, v) * (u - 0.5);
        g.x = x0 + dx * v + px * w;
        g.y = y0 + dy * v + py * w;
        g.z = 0;
        g.c = color;
        g.a = mix(a0, a1, v) * Math.sin(Math.PI * u) ** 1.5 * (1 - 0.3 * Math.abs(Math.sin(v * 7 + x0)));
    });
}
export function hillBand(b: Mesher, P: number, o: HillOptions): void {
    b.grid(Math.round(P / 2), 4, (_i, _j, u, v, g) => {
        const x = (u - 0.5) * P;
        const top =
            o.y +
            o.amp * (periodicNoise(x + P / 2, P, o.seed, o.freq) - 0.35) * 2 +
            o.amp * 0.3 * (periodicNoise(x + P / 2, P, o.seed + 5, o.freq * 3.1) - 0.5);
        g.x = x;
        g.y = mix(o.base, top, v);
        g.z = o.z;
        lerpC(_c, o.bottom, o.top, smooth(0, 1, v) ** 0.8);
        if (v > 0.96) lerpC(_c, _c, o.rim, 0.5);
        g.c = _c;
    });
}
// Unlit bumpy silhouette (overlapping flat discs with a vertical colour gradient): soft foliage for far layers.
function bumpy(
    b: Mesher,
    cx: number,
    cy: number,
    z: number,
    R: number,
    rng: Rng,
    low: THREE.Color,
    high: THREE.Color,
    lobes = 7
): void {
    let layer = 0;
    const disc = (x: number, y: number, rx: number, ry: number): number =>
        b.grid(14, 1, (_i, _j, u, v, g) => {
            const a = u * TAU;
            g.x = x + Math.cos(a) * v * rx;
            g.y = y + Math.sin(a) * v * ry;
            g.z = z + layer * 0.004;
            lerpC(_c, low, high, smooth(-1, 1, (g.y - cy) / R));
            g.c = _c;
        });
    disc(cx, cy, R, R * 0.8);
    layer++;
    for (let k = 0; k < lobes; k++) {
        const a = (k / lobes) * TAU + rng() * 0.5;
        const r = R * (0.62 + rng() * 0.2);
        const rr = R * (0.36 + rng() * 0.2);
        disc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.78, rr, rr * 0.85);
        layer++;
    }
}
export function flatTree(
    b: Mesher,
    x: number,
    baseY: number,
    h: number,
    R: number,
    lobes: number,
    rng: Rng,
    trunkC: THREE.Color,
    leafLow: THREE.Color,
    leafHigh: THREE.Color,
    z: number
): void {
    const pts = sample(
        [
            [x, baseY, z],
            [x + (rng() - 0.5) * 2, baseY + h * 0.5, z],
            [x + (rng() - 0.5) * 3, baseY + h, z],
        ],
        8
    );
    b.tube(pts, (t) => R * (1 - 0.5 * t) + 0.12, { sides: 6, color: trunkC });
    const top = required(pts[pts.length - 1], 'pts[last]');
    for (let k = 0; k < lobes; k++) {
        const a = (k / lobes) * TAU + rng();
        const r = k === 0 ? 0 : R * (2.4 + rng() * 1.6);
        bumpy(
            b,
            top[0] + Math.cos(a) * r,
            top[1] + Math.sin(a) * r * 0.55 + R,
            z + 0.1 + k * 0.05,
            R * (2.5 + rng() * 1.4),
            rng,
            leafLow,
            leafHigh
        );
    }
}
export function cloud(
    b: Mesher,
    x: number,
    y: number,
    w: number,
    h: number,
    color: THREE.Color,
    alpha: number,
    rng: Rng
): void {
    for (let k = 0; k < 4; k++) {
        const cx = x + (rng() - 0.5) * w * 0.55;
        const cy = y + (rng() - 0.5) * h * 0.4;
        const rx = w * (0.22 + rng() * 0.2);
        const ry = h * (0.3 + rng() * 0.25);
        b.grid(18, 4, (_i, _j, u, v, g) => {
            const a = u * TAU;
            g.x = cx + Math.cos(a) * v * rx;
            g.y = cy + Math.sin(a) * v * ry;
            g.z = 0;
            g.c = color;
            g.a = alpha * (1 - v) ** 1.4;
        });
    }
}
export function island(
    F: Mesher,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rng: Rng,
    st: { rockLow: THREE.Color; rockHigh: THREE.Color; top: THREE.Color }
): void {
    const I = new Mesher();
    const seed = (rng() * 99) | 0;
    I.grid(14, 8, (i, _j, u, v, g) => {
        const a = u * TAU;
        const phi = v * Math.PI;
        const sp = Math.sin(phi);
        let r =
            rx *
            Math.pow(sp, 0.7) *
            (phi > Math.PI / 2 ? 1 - 0.78 * Math.pow((phi - Math.PI / 2) / (Math.PI / 2), 1.3) : 1);
        r *= 1 + 0.16 * (noise2(Math.cos(a) * 1.7 + seed, Math.sin(a) * 1.7 + v * 2, seed) - 0.5);
        const yy =
            phi < Math.PI / 2
                ? ry * 0.22 * Math.cos(phi)
                : ry * Math.cos(phi) * (1 + 0.7 * noise2(i * 0.7, seed, seed));
        g.x = x + Math.cos(a) * r;
        g.y = y + yy;
        g.z = z + Math.sin(a) * r * 0.62;
        g.tu = u;
        g.tv = v;
        const topK = smooth(0.25, 0.0, v);
        lerpC(_c, st.rockLow, st.rockHigh, smooth(0, 0.6, v) ** 0.7 * 0.8 + (noise2(a * 2, v * 4, seed) - 0.5) * 0.4);
        lerpC(_c, st.rockHigh, st.top, 0);
        lerpC(_c, _c, st.top, topK);
        scaleC(_c, 0.6 + 0.5 * (1 - v));
        g.c = _c;
    });
    I.smoothNormals();
    F.append(I);
}

export function stars(K: Kit, layer: Layer, count: number, rng: Rng, P: number): void {
    const b = new Mesher({ lit: false });
    for (let k = 0; k < count; k++) {
        const x = (rng() - 0.5) * P;
        const y = -7 + rng() * 24;
        const big = rng() < 0.08;
        const s = big ? 0.16 + rng() * 0.12 : 0.04 + rng() * 0.07;
        const flare = big ? 2.4 : 1.2;
        _c.set(rng() < 0.3 ? '#ffe7c4' : rng() < 0.5 ? '#bfd8ff' : '#ffffff');
        const bright = 0.45 + rng() * 0.55;
        const centre = b.vert(x, y, 0, 0, 0, 1, scaleC(_c.clone(), bright), 0, 0, rng(), 0, rng());
        const a = b.vert(x - s * flare, y, 0, 0, 0, 1, _leafC.setRGB(0, 0, 0), 0, 0, 0, 0, 0);
        const c = b.vert(x, y + s, 0, 0, 0, 1, _leafC, 0, 0, 0, 0, 0);
        const d = b.vert(x + s * flare, y, 0, 0, 0, 1, _leafC, 0, 0, 0, 0, 0);
        const e = b.vert(x, y - s, 0, 0, 0, 1, _leafC, 0, 0, 0, 0, 0);
        b.tri(centre, a, c);
        b.tri(centre, c, d);
        b.tri(centre, d, e);
        b.tri(centre, e, a);
    }
    K.periodic(layer, b, K.mats.stars, -39.5);
}
export function aurora(
    b: Mesher,
    x0: number,
    len: number,
    y0: number,
    h: number,
    seed: number,
    c0: THREE.Color,
    c1: THREE.Color
): void {
    b.grid(64, 8, (_i, _j, u, v, g) => {
        const x = x0 + u * len;
        const wave = Math.sin(u * 7 + seed) * 1.3 + Math.sin(u * 15 + seed * 2) * 0.45;
        g.x = x;
        g.y = y0 + v * h + wave;
        g.z = 0;
        g.sway = v;
        g.phase = (u * 2 + seed * 0.1) % 1;
        lerpC(_c, c0, c1, smooth(0.1, 1, v));
        g.c = _c;
        g.a =
            (0.6 + 0.4 * noise2(u * 9, seed, seed)) *
            Math.sin(Math.PI * u) ** 0.6 *
            smooth(0, 0.18, v) *
            (1 - smooth(0.5, 1, v)) *
            0.65;
    });
}
export function peaks(b: Mesher, P: number, o: HillOptions): void {
    b.grid(Math.round(P), 3, (_i, _j, u, v, g) => {
        const x = (u - 0.5) * P;
        const n = periodicNoise(x + P / 2, P, o.seed, o.freq);
        const top =
            o.y +
            o.amp *
                Math.pow(Math.abs(n - 0.5) * 2, 0.8) *
                2.2 *
                (0.5 + periodicNoise(x + P / 2, P, o.seed + 4, o.freq * 2.3));
        g.x = x;
        g.y = mix(o.base, top, v);
        g.z = o.z;
        lerpC(_c, o.bottom, o.top, smooth(0, 1, v));
        if (v > 0.97) lerpC(_c, _c, o.rim, 0.6);
        g.c = _c;
    });
}
