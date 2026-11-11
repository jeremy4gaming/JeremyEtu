import * as THREE from 'three/webgpu';
import type { Kit } from './Kit.ts';
import { Mesher } from './Mesher.ts';
import type { GoldTone, Layer, Tone, Vec3 } from './Types.ts';
import { noise2, sample, smooth, TAU } from './MathUtil.ts';
import { _c, col, lerpC, scaleC } from './Color.ts';
import { place, sharedGeo } from './Geometry.ts';

export function spinner(
    K: Kit,
    layer: Layer,
    mesher: Mesher,
    material: THREE.Material,
    positions: Vec3[],
    z: number,
    speed: number
): void {
    const geometry = K.geometry(mesher);
    const meshes: [THREE.Mesh, number, number][] = [];
    for (const i of [-1, 0, 1])
        for (const [x, y, dir] of positions) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(x + i * layer.period, y, z);
            layer.inner.add(mesh);
            meshes.push([mesh, dir, x]);
        }
    K.ticks.push((t, calm) => {
        for (const [mesh, dir, x] of meshes) mesh.rotation.z = (calm ? 0 : t * speed * dir) + x * 0.37;
    });
}

export function arcade(
    b: Mesher,
    x0: number,
    y0: number,
    n: number,
    span: number,
    pier: number,
    h: number,
    depth: number,
    tone: Tone
): number {
    const plinth = 0.9;
    const cornice = 1.1;
    const total = n * span + (n + 1) * pier;
    const shape = new THREE.Shape();
    const trim = { ...tone, gold: tone.light };
    shape.moveTo(0, 0);
    shape.lineTo(total, 0);
    shape.lineTo(total, h);
    shape.lineTo(0, h);
    shape.lineTo(0, 0);
    for (let i = 0; i < n; i++) {
        const hx = pier + i * (span + pier);
        const spring = h - cornice - span / 2 - 0.7;
        const hole = new THREE.Path();
        hole.moveTo(hx, plinth);
        hole.lineTo(hx + span, plinth);
        hole.lineTo(hx + span, spring);
        hole.absarc(hx + span / 2, spring, span / 2, 0, Math.PI, false);
        hole.lineTo(hx, plinth);
        shape.holes.push(hole);
    }
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10 });
    b.geo(
        geometry,
        new THREE.Matrix4().makeTranslation(x0, y0, -depth / 2),
        (x, y, _z, _nx, ny, nz) => {
            const u = (y - y0) / h;
            const streak = noise2(x * 0.5, y * 0.1, 3);
            lerpC(_c, tone.dark, tone.mid, smooth(0, 0.5, u) * 0.9 + streak * 0.3);
            lerpC(_c, _c, tone.light, smooth(h - cornice - y0, h - y0, y) * 0.5);
            scaleC(_c, 0.6 + 0.4 * Math.abs(nz) + (ny > 0.5 ? 0.15 : 0));
            lerpC(_c, _c, tone.shade, (1 - Math.abs(nz)) * 0.3);
            return _c;
        },
        { uvScale: 0.1 }
    );
    geometry.dispose();
    const box = sharedGeo('box', () => new THREE.BoxGeometry(1, 1, 1));
    b.geo(
        box,
        place(x0 + total / 2, y0 + h - cornice * 0.45, 0, 0, 0, 0, total + 0.6, cornice * 0.8, depth + 0.7),
        (_px, _py, _pz, _nx, ny) => lerpC(_c, tone.mid, tone.light, 0.55 + 0.35 * smooth(-0.2, 0.9, ny)),
        { uvScale: 0.1 }
    );
    b.geo(
        box,
        place(x0 + total / 2, y0 + 0.25, 0, 0, 0, 0, total + 0.4, 0.7, depth + 0.4),
        tone.dark.clone().lerp(tone.shade, 0.3),
        { uvScale: 0.1 }
    );
    for (let i = 0; i < n; i++) {
        const cx = x0 + pier + i * (span + pier) + span / 2;
        const rad = span / 2 + 0.16;
        archRib(b, cx - rad, cx + rad, y0 + h - cornice - span / 2 - 0.7, 0.2, trim, depth / 2 + 0.03, 1);
    }
    return total;
}
export function tower(
    b: Mesher,
    x: number,
    baseY: number,
    h: number,
    r: number,
    tone: Tone,
    roofColor: THREE.Color,
    windows = true
): void {
    const cyl = sharedGeo('cyl14', () => new THREE.CylinderGeometry(0.82, 1, 1, 14, 1, false));
    const cone = sharedGeo('cone14', () => new THREE.ConeGeometry(1, 1, 14, 1));
    b.geo(cyl, place(x, baseY + h / 2, 0, 0, 0, 0, r, h, r), (px, py, _pz, nx, ny) => {
        const u = (py - baseY) / h;
        lerpC(_c, tone.dark, tone.mid, 0.35 + 0.5 * smooth(0, 0.7, u) + (noise2(px * 1.3, py * 0.3, 5) - 0.5) * 0.3);
        lerpC(
            _c,
            _c,
            tone.light,
            smooth(0.9, 1, u) * 0.6 + 0.35 * smooth(0.04, 0, Math.abs(((u * 4) % 1) - 0.5) - 0.46)
        );
        return scaleC(_c, 0.72 + 0.28 * smooth(-0.6, 0.8, nx * -0.6 + ny * 0.2 + 0.4));
    });
    b.geo(cone, place(x, baseY + h + r * 0.62, 0, 0, 0, 0, r * 1.32, r * 1.25, r * 1.32), (px, py, _pz, nx, ny) => {
        lerpC(_c, roofColor, col('#58b79e'), smooth(0.2, 1, noise2(px * 1.7, py * 1.7, 8)) * 0.55);
        return scaleC(_c, 0.75 + 0.35 * smooth(-0.4, 0.9, ny + nx * -0.4));
    });
    b.sphere(x, baseY + h + r * 1.28 + r * 0.55, 0, r * 0.13, r * 0.13, r * 0.13, {
        seg: 6,
        rings: 4,
        color: col('#f2c866'),
        glow: 0.7,
    });
    if (windows)
        for (let k = 0; k < 3; k++) {
            const wy = baseY + h * (0.22 + k * 0.26);
            b.geo(
                sharedGeo('box', () => new THREE.BoxGeometry(1, 1, 1)),
                place(x, wy, r * 0.9, 0, 0, 0, r * 0.26, r * 0.5, 0.2),
                (_px, py) => {
                    lerpC(_c, col('#ffcf7a'), col('#ff9d52'), smooth(wy - r * 0.25, wy + r * 0.25, py));
                    return _c;
                },
                { glow: 1 }
            );
        }
}

export function copperColor(out: THREE.Color, seed: number, x: number, y: number): THREE.Color {
    lerpC(out, col('#a85a34'), col('#e39a5b'), noise2(x * 0.9, y * 0.9, seed));
    return lerpC(out, out, col('#4fae98'), smooth(0.55, 0.85, noise2(x * 0.5 + 9, y * 0.5, seed + 3)) * 0.6);
}
export function wheel(b: Mesher, R: number, seed: number): void {
    const ring = (r: number, w: number, z: number): void => {
        const pts: Vec3[] = [];
        for (let i = 0; i <= 30; i++) {
            const a = (i / 30) * TAU;
            pts.push([Math.cos(a) * r, Math.sin(a) * r, z]);
        }
        b.tube(pts, w, { sides: 6, color: (_t, _a, _dx, _dy, _dz, p) => copperColor(_c, seed, p[0], p[1]) });
    };
    ring(R, 0.24, 0.45);
    ring(R * 0.8, 0.17, 0.45);
    ring(R, 0.24, -0.45);
    ring(R * 0.8, 0.17, -0.45);
    const box = sharedGeo('box', () => new THREE.BoxGeometry(1, 1, 1));
    for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        const cs = Math.cos(a);
        const sn = Math.sin(a);
        for (const z of [0.3, -0.3])
            b.tube(
                [
                    [cs * R * 0.1, sn * R * 0.1, z],
                    [cs * R * 0.8, sn * R * 0.8, z],
                ],
                0.12,
                { sides: 5, color: (_t, _an, _dx, _dy, _dz, p) => copperColor(_c, seed + 1, p[0], p[1]) }
            );
        b.geo(box, place(cs * (R + 0.2), sn * (R + 0.2), 0, 0, 0, a, 0.9, 1.5, 1.05), (px, py) =>
            copperColor(_c, seed + 2, px, py)
        );
    }
    b.sphere(0, 0, 0, 0.7, 0.7, 0.7, { seg: 8, rings: 5, color: col('#d9a45a'), glow: 0.1 });
}
export function halo(b: Mesher, x: number, y: number, r: number, color: THREE.Color, alpha: number): void {
    b.grid(20, 5, (_i, _j, u, v, g) => {
        const a = u * TAU;
        g.x = x + Math.cos(a) * v * r;
        g.y = y + Math.sin(a) * v * r;
        g.z = 0;
        g.c = color;
        g.a = alpha * (1 - v) ** 2;
    });
}
export function column(
    b: Mesher,
    x: number,
    y0: number,
    y1: number,
    R: number,
    tone: GoldTone,
    seed: number,
    z = 0
): void {
    const cyl = sharedGeo('cyl24', () => new THREE.CylinderGeometry(1, 1, 1, 24, 1));
    const h = y1 - y0;
    const stone = (px: number, py: number, _pz: number, nx: number, _ny: number): THREE.Color => {
        lerpC(
            _c,
            tone.dark,
            tone.mid,
            0.4 + 0.5 * smooth(-0.8, 0.9, nx * -0.8 + 0.2) + (noise2(px * 2, py * 0.3, seed) - 0.5) * 0.3
        );
        lerpC(_c, _c, tone.light, smooth(y1 - 2.2, y1, py) * 0.4);
        return _c;
    };
    b.tube(
        sample(
            [
                [x, y0 + 0.8, z],
                [x, y0 + h * 0.5, z],
                [x, y1 - 1.1, z],
            ],
            6
        ),
        (t) => R * (1 - 0.1 * t),
        {
            sides: 24,
            bump: (a) => 1 + 0.06 * Math.cos(a * 12),
            color: (_t, _a, dx, dy, _dz, p) => stone(p[0], p[1], p[2], dx, dy),
        }
    );
    b.geo(cyl, place(x, y0 + 0.2, z, 0, 0, 0, R * 1.42, 0.4, R * 1.42), stone);
    b.geo(cyl, place(x, y0 + 0.65, z, 0, 0, 0, R * 1.18, 0.5, R * 1.18), stone);
    b.geo(
        sharedGeo('cyl24f', () => new THREE.CylinderGeometry(1.5, 0.92, 1, 24, 1)),
        place(x, y1 - 0.55, z, 0, 0, 0, R, 1.1, R),
        stone
    );
    b.geo(
        sharedGeo('box', () => new THREE.BoxGeometry(1, 1, 1)),
        place(x, y1 + 0.12, z, 0, 0, 0, R * 3.3, 0.36, R * 3.3),
        stone
    );
    b.geo(cyl, place(x, y1 - 1.3, z, 0, 0, 0, R * 1.04, 0.14, R * 1.04), tone.gold, { glow: 0.2 });
}
export function archRib(
    b: Mesher,
    xa: number,
    xb: number,
    ySpring: number,
    rib: number,
    tone: GoldTone,
    z = 0,
    rise = 0.9
): void {
    const cx = (xa + xb) / 2;
    const rad = (xb - xa) / 2;
    const pts: Vec3[] = [];
    for (let i = 0; i <= 16; i++) {
        const a = Math.PI - (i / 16) * Math.PI;
        pts.push([cx + Math.cos(a) * rad, ySpring + Math.sin(a) * rad * rise, z]);
    }
    b.tube(pts, rib, {
        sides: 8,
        color: (t, _a, _dx, dy) => {
            lerpC(_c, tone.dark, tone.mid, 0.4 + 0.4 * smooth(-0.6, 0.8, dy) + 0.2 * Math.sin(t * 9));
            return lerpC(_c, _c, tone.gold, smooth(0.6, 0.9, Math.abs(dy)) * 0.35);
        },
    });
}
export function lamp(b: Mesher, x: number, y: number, len: number, glowColor: THREE.Color): void {
    b.tube(
        [
            [x, y, 0],
            [x, y - len, 0],
        ],
        0.035,
        { sides: 4, color: col('#d9ab55') }
    );
    const cyl = sharedGeo('cyl8', () => new THREE.CylinderGeometry(0.9, 0.72, 1, 8, 1));
    const cone = sharedGeo('cone8', () => new THREE.ConeGeometry(1, 1, 8, 1));
    b.geo(cyl, place(x, y - len - 0.6, 0, 0, 0, 0, 0.45, 1.1, 0.45), glowColor, { glow: 1.2 });
    b.geo(cone, place(x, y - len + 0.12, 0, 0, 0, 0, 0.62, 0.5, 0.62), col('#7a5a2e'));
    b.sphere(x, y - len - 1.25, 0, 0.15, 0.2, 0.15, { seg: 6, rings: 4, color: col('#d9ab55'), glow: 0.3 });
}
export function drape(
    b: Mesher,
    x: number,
    yTop: number,
    w: number,
    len: number,
    c0: THREE.Color,
    c1: THREE.Color,
    seed: number
): void {
    const D = new Mesher();
    D.grid(
        16,
        12,
        (_i, _j, u, v, g) => {
            const fold = Math.sin(u * Math.PI * 7 + seed) * 0.5 + 0.5;
            g.x = x + (u - 0.5) * w * (1 - 0.1 * v) + Math.sin(v * 2.4 + seed) * 0.12 * v;
            g.y = yTop - v * len - Math.abs(u - 0.5) * 0.9 * smooth(0.65, 1, v) * 0.6;
            g.z = 0.25 + fold * 0.42 * (0.3 + v);
            g.sway = v;
            g.phase = (seed * 0.13) % 1;
            lerpC(_c, c0, c1, fold * 0.8 + v * 0.2);
            scaleC(_c, 0.65 + 0.5 * fold);
            if (v < 0.07) lerpC(_c, _c, col('#e6b85a'), 0.8);
            g.c = _c;
            g.glow = v < 0.07 ? 0.2 : 0;
            g.tu = u * 2;
            g.tv = v * 3;
        },
        true
    );
    D.smoothNormals();
    b.append(D);
}
