import type * as THREE from 'three/webgpu';
import type { Mesher } from './Mesher.ts';
import type { Rng, Style, Vec3 } from './Types.ts';
import { noise2, smooth, TAU } from './MathUtil.ts';
import { _c, _c2, lerpC, scaleC } from './Color.ts';
import { required } from '../../../shared/required.ts';

export function blade(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    h: number,
    wd: number,
    lean: number,
    c0: THREE.Color,
    c1: THREE.Color,
    phase = 0
): void {
    const down = h < 0;
    const mx = x + lean * 0.4;
    const my = y + h * 0.55;
    const tx = x + lean;
    const ty = y + h;
    const ny = down ? -0.3 : 0.4;
    const ids: [number, number, number, number, number] = [
        b.vert(x - wd / 2, y, z, lean * 0.3, ny, 1, c0, 0, 0, 0, 0, phase),
        b.vert(x + wd / 2, y, z, lean * 0.3, ny, 1, c0, 1, 0, 0, 0, phase),
        b.vert(mx - wd * 0.36, my, z, lean * 0.3, ny, 1, c1, 0, 0.5, 0.45, 0, phase),
        b.vert(mx + wd * 0.36, my, z, lean * 0.3, ny, 1, c1, 1, 0.5, 0.45, 0, phase),
        b.vert(tx, ty, z, lean * 0.3, ny, 1, c1, 0.5, 1, 1, 0, phase),
    ];
    const back: [number, number, number, number, number] = [
        b.vert(x - wd / 2, y, z, lean * 0.3, ny, -1, c0, 0, 0, 0, 0, phase),
        b.vert(x + wd / 2, y, z, lean * 0.3, ny, -1, c0, 1, 0, 0, 0, phase),
        b.vert(mx - wd * 0.36, my, z, lean * 0.3, ny, -1, c1, 0, 0.5, 0.45, 0, phase),
        b.vert(mx + wd * 0.36, my, z, lean * 0.3, ny, -1, c1, 1, 0.5, 0.45, 0, phase),
        b.vert(tx, ty, z, lean * 0.3, ny, -1, c1, 0.5, 1, 1, 0, phase),
    ];
    const [a0, a1, a2, a3, a4] = ids;
    const [d0, d1, d2, d3, d4] = back;
    if (!down) {
        b.tri(a0, a1, a3);
        b.tri(a0, a3, a2);
        b.tri(a2, a3, a4);
        b.tri(d0, d3, d1);
        b.tri(d0, d2, d3);
        b.tri(d2, d4, d3);
    } else {
        b.tri(a0, a3, a1);
        b.tri(a0, a2, a3);
        b.tri(a2, a4, a3);
        b.tri(d0, d1, d3);
        b.tri(d0, d3, d2);
        b.tri(d2, d3, d4);
    }
}
export function tuft(b: Mesher, x: number, z: number, rng: Rng, st: Style, maxH: number, bladeCount: number): void {
    for (let k = 0; k < bladeCount; k++) {
        const h = maxH * (0.45 + rng() * 0.55);
        const lean = (rng() - 0.5) * 0.16;
        const t = rng();
        lerpC(_c, required(st.grass[0], 'st.grass[0]'), required(st.grass[1], 'st.grass[1]'), t);
        lerpC(_c2, required(st.grass[1], 'st.grass[1]'), required(st.grass[2], 'st.grass[2]'), rng());
        blade(
            b,
            x + (k - bladeCount / 2) * 0.04 + (rng() - 0.5) * 0.04,
            -0.02,
            z + rng() * 0.12,
            h,
            0.06 + rng() * 0.05,
            lean * 1.2,
            _c,
            _c2,
            rng()
        );
    }
}
export function rock(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    st: { stone: THREE.Color[]; moss: THREE.Color },
    rng: Rng,
    mossy = 0.7,
    angular = false
): void {
    const pick = required(st.stone[(rng() * st.stone.length) | 0], 'st.stone[index]');
    const seed = (rng() * 1000) | 0;
    const bright = 0.86 + rng() * 0.3;
    b.sphere(x, y, z, rx, ry, rz, {
        seg: angular ? 5 : 7,
        rings: angular ? 3 : 4,
        noise: angular ? 0.3 : 0.2,
        seed,
        color: (ux, uy, uz) => {
            lerpC(_c, pick, st.moss, smooth(0.15, 0.85, uy) * mossy * (0.6 + noise2(ux * 3, uz * 3, seed) * 0.8));
            scaleC(_c, bright * (0.55 + 0.45 * smooth(-0.9, 0.35, uy)));
            return _c;
        },
    });
}
export function hangRoot(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    len: number,
    st: Style,
    rng: Rng,
    thick = 0.07
): void {
    const pts: Vec3[] = [];
    const sway = (rng() - 0.5) * 0.9;
    const seg = 5;
    for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        pts.push([
            x + Math.sin(t * 3 + sway * 4) * 0.14 * len + sway * t * 0.5,
            y - t * len,
            z + Math.sin(t * 5 + x) * 0.03,
        ]);
    }
    b.tube(pts, (t) => thick * (1 - t * 0.82) + 0.01, {
        sides: 5,
        phase: rng(),
        sway: (t) => t,
        color: (t) => {
            lerpC(_c, st.root, st.rootTip, Math.pow(t, 0.8));
            scaleC(_c, 1.05 - t * 0.2);
            return _c;
        },
    });
}
export function crystal(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    h: number,
    r: number,
    tilt: number,
    c0: THREE.Color,
    c1: THREE.Color,
    glow = 1
): void {
    const sides = 6;
    const ca = Math.cos(tilt);
    const sa = Math.sin(tilt);
    const ring0: Vec3[] = [];
    const ring1: Vec3[] = [];
    const at = (lx: number, ly: number, lz: number): Vec3 => [x + lx * ca - ly * sa, y + lx * sa + ly * ca, z + lz];
    for (let j = 0; j < sides; j++) {
        const a = (j / sides) * TAU;
        ring0.push(at(Math.cos(a) * r, 0, Math.sin(a) * r * 0.7));
        ring1.push(at(Math.cos(a) * r * 0.9, h * 0.72, Math.sin(a) * r * 0.63));
    }
    const tip = at(0.0, h, 0);
    const face = (
        p: Vec3,
        q: Vec3,
        rr: Vec3,
        c?: THREE.Color,
        gl?: number
    ): [number, number, number, THREE.Color | undefined, number | undefined] => {
        const ux = q[0] - p[0];
        const uy = q[1] - p[1];
        const uz = q[2] - p[2];
        const vx = rr[0] - p[0];
        const vy = rr[1] - p[1];
        const vz = rr[2] - p[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
        return [nx, ny, nz, c, gl];
    };
    for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides;
        const a = required(ring0[j], 'ring0[j]');
        const bb = required(ring0[k], 'ring0[k]');
        const c = required(ring1[k], 'ring1[k]');
        const d = required(ring1[j], 'ring1[j]');
        const [nx, ny, nz] = face(a, bb, c);
        const shade = 0.78 + 0.22 * Math.cos(j * 1.7);
        const ia = b.vert(a[0], a[1], a[2], nx, ny, nz, scaleC(_c.copy(c0), shade), 0, 0, 0, glow * 0.25);
        const ib = b.vert(bb[0], bb[1], bb[2], nx, ny, nz, _c, 1, 0, 0, glow * 0.25);
        const ic = b.vert(c[0], c[1], c[2], nx, ny, nz, scaleC(lerpC(_c2, c0, c1, 0.7), shade), 1, 1, 0, glow * 0.8);
        const id = b.vert(d[0], d[1], d[2], nx, ny, nz, _c2, 0, 1, 0, glow * 0.8);
        b.quad(ia, ib, ic, id);
        const [tx, ty, tz] = face(d, c, tip);
        const it0 = b.vert(d[0], d[1], d[2], tx, ty, tz, scaleC(lerpC(_c2, c0, c1, 0.8), shade), 0, 0, 0, glow * 0.9);
        const it1 = b.vert(c[0], c[1], c[2], tx, ty, tz, _c2, 1, 0, 0, glow * 0.9);
        const it2 = b.vert(tip[0], tip[1], tip[2], tx, ty, tz, c1, 0.5, 1, 0, glow);
        b.tri(it0, it1, it2);
    }
}
export function mushroom(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    s: number,
    cap: THREE.Color,
    stem: THREE.Color,
    glow: number,
    rng: Rng
): void {
    b.tube(
        [
            [x, y - 0.02, z],
            [x + 0.01, y + 0.5 * s, z],
            [x, y + s, z],
        ],
        [0.05 * s, 0.035 * s, 0.03 * s],
        { sides: 5, color: stem }
    );
    b.sphere(x, y + s * 1.02, z, 0.2 * s, 0.13 * s, 0.18 * s, {
        seg: 7,
        rings: 3,
        noise: 0.08,
        seed: (rng() * 99) | 0,
        glow,
        color: (_ux, uy) => {
            lerpC(_c, cap, stem, smooth(0.55, 1, uy) * 0.5);
            return _c;
        },
    });
}
export function flower(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    s: number,
    petal: THREE.Color,
    centre: THREE.Color,
    rng: Rng
): void {
    const top = y + s;
    b.tube(
        [
            [x, y - 0.02, z],
            [x + (rng() - 0.5) * 0.04, y + s * 0.55, z],
            [x, top, z],
        ],
        0.012,
        { sides: 4, color: _c.set('#4e8a3d'), sway: (t) => t }
    );
    const n = 5;
    const rot = rng() * TAU;
    for (let k = 0; k < n; k++) {
        const a = rot + (k / n) * TAU;
        b.leaf(
            [x, top, z + 0.01],
            [Math.cos(a), Math.sin(a), 0.0],
            [-Math.sin(a), Math.cos(a), 0],
            0.1 * s * 3.2,
            0.075 * s * 3,
            0,
            petal,
            [0, 0.3, 1],
            { dark: 0.85, glow: 0.12, sway: 0.5 }
        );
    }
    b.sphere(x, top, z + 0.02, 0.022 * s * 3, 0.022 * s * 3, 0.02 * s * 3, {
        seg: 5,
        rings: 3,
        color: centre,
        glow: 0.5,
    });
}
export function hangIvy(b: Mesher, x: number, y: number, z: number, len: number, st: Style, rng: Rng): void {
    const pts: Vec3[] = [];
    for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        pts.push([x + Math.sin(t * 4 + x) * 0.12, y - t * len, z + 0.02]);
    }
    b.tube(pts, 0.018, { sides: 4, color: st.root, sway: (t) => t, phase: rng() });
    for (let i = 1; i <= Math.floor(len * 3.4); i++) {
        const t = i / (len * 3.4 + 1);
        const py = y - t * len;
        const side = i % 2 ? 1 : -1;
        lerpC(_c, st.moss, st.root, rng() * 0.6);
        b.leaf(
            [x + Math.sin(t * 4 * 1 + x) * 0.12, py, z + 0.03],
            [side * 0.5, -0.8, 0.1],
            [0.8, side * 0.5, 0],
            0.2 + rng() * 0.09,
            0.19,
            3,
            _c,
            [0, 0.2, 1],
            { sway: 0.8, phase: rng(), dark: 0.8 }
        );
    }
}
function crystalEdges(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    h: number,
    r: number,
    tilt: number,
    color: THREE.Color
): void {
    const ca = Math.cos(tilt);
    const sa = Math.sin(tilt);
    const at = (lx: number, ly: number, lz: number): Vec3 => [x + lx * ca - ly * sa, y + lx * sa + ly * ca, z + lz];
    for (let j = 0; j < 6; j++) {
        const a = (j / 6) * TAU;
        b.tube(
            [
                at(Math.cos(a) * r, 0, Math.sin(a) * r * 0.7),
                at(Math.cos(a) * r * 0.9, h * 0.72, Math.sin(a) * r * 0.63),
                at(0, h, 0),
            ],
            [r * 0.032 + 0.016, r * 0.03 + 0.012, 0.01],
            { sides: 4, color, glow: 1 }
        );
    }
}
export function spire(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    h: number,
    r: number,
    tilt: number,
    c0: THREE.Color,
    c1: THREE.Color,
    edge: THREE.Color,
    solidMesh: Mesher = b
): void {
    crystal(b, x, y, z, h, r, tilt, c0, c1, 0.42);
    crystalEdges(solidMesh, x, y, z, h, r * 1.01, tilt, edge);
}
