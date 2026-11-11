import type * as THREE from 'three/webgpu';
import type { Kit } from './Kit.ts';
import { Mesher } from './Mesher.ts';
import type { CanopyOptions, GiantTreeOptions, LeafOptions, TreeStuff, Vec3 } from './Types.ts';
import { clamp, cross, dot, makeRandom, noise2, sample, smooth, TAU, unit } from './MathUtil.ts';
import { _c, col, lerpC, ramp, scaleC } from './Color.ts';
import { required } from '../../../shared/required.ts';

const leafCol = (S: TreeStuff, index: number) => required(S.leafCols[index], `leafCols[${index}]`);

export function leafCard(
    b: Mesher,
    p: Vec3,
    upIn: Vec3,
    nrmIn: Vec3,
    len: number,
    wid: number,
    cell: number,
    color: THREE.Color,
    o: LeafOptions = {}
): void {
    const up = unit(upIn);
    let fn = unit(nrmIn);
    const d = dot(fn, up);
    fn = unit([fn[0] - up[0] * d, fn[1] - up[1] * d, fn[2] - up[2] * d]);
    const side = unit(cross(up, fn));
    b.leaf(p, up, side, len, wid, cell, color, unit(nrmIn), o);
}
export function canopyCluster(
    S: TreeStuff,
    cx: number,
    cy: number,
    cz: number,
    rr: number,
    count: number,
    o: CanopyOptions = {}
): void {
    const { rng, solid, leaf } = S;
    const sx = o.sx ?? 1.15;
    const sy = o.sy ?? 0.82;
    const len0 = o.len ?? rr * 0.3;
    const phase = rng();
    solid.sphere(cx, cy - rr * 0.04, cz - 0.9, rr * 0.42 * sx, rr * 0.34 * sy, rr * 0.12, {
        seg: 12,
        rings: 6,
        noise: 0.18,
        seed: (rng() * 99) | 0,
        color: (_ux, uy) => {
            lerpC(_c, leafCol(S, 0), leafCol(S, 1), 0.2 + 0.3 * uy);
            return scaleC(_c, 0.6);
        },
    });
    for (let i = 0; i < count * 0.35; i++) {
        const th = rng() * TAU;
        const r = rr * (0.08 + 0.4 * Math.sqrt(rng()));
        const px = cx + Math.cos(th) * r * sx;
        const py = cy + Math.sin(th) * r * sy;
        const ang = rng() * TAU;
        lerpC(_c, leafCol(S, 0), leafCol(S, 1), rng() * 0.6);
        scaleC(_c, 0.8);
        leafCard(
            leaf,
            [px, py, cz - 0.1 + rng() * 0.4],
            [Math.cos(ang), Math.sin(ang) - 0.2, 0.1],
            [Math.cos(th) * 0.5, Math.sin(th) * 0.5 + 0.2, 0.9],
            len0 * 0.85,
            len0 * 0.6,
            0,
            _c,
            { sway: o.sway ?? 0.55, phase: phase + rng() * 0.15, dark: 0.7, glow: o.glow ?? 0.2 }
        );
    }
    for (let i = 0; i < count; i++) {
        const th = rng() * TAU;
        const r = rr * (0.42 + 0.58 * Math.sqrt(rng()));
        const ex = Math.cos(th);
        const ey = Math.sin(th);
        const px = cx + ex * r * sx;
        const py = cy + ey * r * sy;
        const pz = cz + (rng() - 0.35) * rr * 0.45;
        const nrm = unit([ex * 0.8, ey * 0.8 + 0.28, 0.75 + rng() * 0.2]);
        const ang = Math.atan2(ey, ex) + (rng() - 0.5) * 1.5;
        const up: Vec3 = [Math.cos(ang), Math.sin(ang) - 0.38, (rng() - 0.3) * 0.3];
        const lightness = clamp(
            0.48 + 0.55 * ey * (r / rr) + (noise2(px * 0.5, py * 0.5, 4) - 0.5) * 0.45 + (rng() - 0.5) * 0.18
        );
        ramp(
            _c,
            [
                [0, leafCol(S, 0)],
                [0.5, leafCol(S, 1)],
                [1, leafCol(S, 2)],
            ],
            lightness
        );
        const len = len0 * (0.75 + rng() * 0.6);
        leafCard(leaf, [px, py, pz], up, nrm, len, len * (0.62 + rng() * 0.25), rng() < 0.15 ? 3 : 0, _c, {
            sway: o.sway ?? 0.55,
            phase: phase + rng() * 0.15,
            dark: 0.7 + 0.2 * (r / rr),
            bend: 0.12,
            glow: o.glow ?? 0.2,
        });
    }
}
export function vine(
    S: TreeStuff,
    x: number,
    y: number,
    len: number,
    z: number,
    o: { seg?: number; r?: number; leaf?: number | undefined } = {}
): void {
    const { rng, solid, leaf } = S;
    const pts: Vec3[] = [];
    const seg = o.seg ?? 8;
    const phase = rng();
    const bendX = (rng() - 0.5) * 0.7;
    for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        pts.push([x + bendX * Math.sin(t * 2.4) * 0.5, y - t * len, z]);
    }
    solid.tube(pts, o.r ?? 0.045, { sides: 4, phase, sway: (t) => t, color: S.vineCol });
    const leafLen = o.leaf ?? 0.5;
    const n = Math.floor(len / (leafLen * 0.9));
    for (let i = 1; i <= n; i++) {
        const t = i / (n + 1);
        const p = required(pts[Math.min(seg, Math.round(t * seg))], 'pts[index]');
        const side = i % 2 ? 1 : -1;
        lerpC(_c, leafCol(S, 0), leafCol(S, 2), rng() * 0.8);
        leafCard(
            leaf,
            [p[0], p[1], p[2] + 0.02],
            [side * 0.55, -0.82, 0.1],
            [0, 0.1, 1],
            leafLen * (0.8 + rng() * 0.5),
            leafLen * 0.8,
            rng() < 0.6 ? 3 : 0,
            _c,
            { sway: 0.4 + t, phase, dark: 0.7 }
        );
    }
}
export function fern(S: TreeStuff, x: number, y: number, z: number, size: number, count = 8, dark = 0.7): void {
    const { rng, leaf } = S;
    for (let i = 0; i < count; i++) {
        const a = (i / (count - 1) - 0.5) * 2.3 + (rng() - 0.5) * 0.25;
        const up: Vec3 = [Math.sin(a), Math.cos(a) * 0.9, 0.18 + rng() * 0.2];
        lerpC(_c, leafCol(S, 0), leafCol(S, 1), 0.35 + rng() * 0.5);
        leafCard(
            leaf,
            [x, y, z + rng() * 0.3],
            up,
            [Math.sin(a) * 0.25, 0.5, 1],
            size * (0.7 + rng() * 0.4),
            size * 0.46,
            2,
            _c,
            { segs: 2, bend: 0.28, sway: 0.5, phase: rng(), dark }
        );
    }
}
export function giantTree(
    S: TreeStuff,
    x: number,
    baseY: number,
    height: number,
    R: number,
    o: GiantTreeOptions = {}
): Vec3[] {
    const { rng, solid } = S;
    const lean = (rng() - 0.5) * (o.lean ?? 8);
    const seed = (rng() * 1000) | 0;
    const ctrl: Vec3[] = [
        [x, baseY - 1, 0],
        [x + lean * 0.12, baseY + height * 0.25, 0.2],
        [x + lean * 0.7, baseY + height * 0.62, -0.2],
        [x + lean, baseY + height, 0],
    ];
    const pts = sample(ctrl, 24);
    const N = pts.length - 1;
    solid.tube(pts, (t) => R * (1 - 0.5 * t) * (1 + 1.25 * Math.exp(-((t * 9) ** 2))), {
        sides: 14,
        uRepeat: 2,
        vRepeat: height / 8,
        bump: (a, t) => 1 + 0.09 * (noise2(a * 1.9 + seed, t * 6, seed) - 0.5) * 2 + 0.035 * Math.sin(a * 9 + t * 3),
        color: (t, a) => {
            const ridge = noise2(a * 2.3 + seed, t * 9, seed + 3);
            lerpC(_c, S.barkDark, S.barkLight, 0.25 + ridge * 0.6);
            const m =
                smooth(0.52, 0.82, noise2(a * 1.1 + t * 3, t * 4, seed + 8)) * (1 - 0.6 * t) +
                smooth(0.05, 0.0, t) * 0.4;
            lerpC(_c, _c, S.moss, clamp(m * 0.75));
            return scaleC(_c, 0.8 + 0.3 * ridge);
        },
    });
    giantTreeRoots(S, x, baseY, R, o.roots ?? 4);
    // limbs with canopy clusters
    const clusters: Vec3[] = [];
    for (let k = 0; k < (o.limbs ?? 3); k++) {
        const t0 = 0.5 + 0.18 * k + rng() * 0.05;
        const bi = Math.min(N, Math.round(t0 * N));
        const base = required(pts[bi], 'pts[bi]');
        const side = k % 2 ? 1 : -1;
        const end: Vec3 = [
            base[0] + side * (o.reach ?? 6) * (0.7 + rng() * 0.6),
            base[1] + 1.5 + rng() * 3.5,
            base[2] + (rng() - 0.5) * 2,
        ];
        const lp = sample(
            [
                base,
                [base[0] + side * 1.8, base[1] + 0.8, base[2]],
                [(base[0] + end[0]) / 2, (base[1] + end[1]) / 2 + 0.6, base[2]],
                end,
            ],
            8
        );
        solid.tube(lp, (t) => R * 0.42 * (1 - t * 0.78) * (1 - 0.35 * t0) + 0.06, {
            sides: 7,
            color: (t) => {
                lerpC(_c, S.barkDark, S.barkLight, 0.5);
                lerpC(_c, _c, S.moss, smooth(0.5, 1, t) * 0.5);
                return _c;
            },
        });
        clusters.push(end);
    }
    clusters.push(required(pts[N], 'pts[N]'));
    for (const [cx, cy, cz] of clusters)
        canopyCluster(S, cx, cy, cz, (o.canopy ?? 4) * (0.8 + rng() * 0.45), o.leaves ?? 80, {
            len: o.leafLen,
            sway: o.sway,
        });
    if (o.vines) giantTreeVines(S, clusters, o.vines, o.canopy ?? 4, o.vineLeaf);
    return clusters;
}
function giantTreeRoots(S: TreeStuff, x: number, baseY: number, R: number, count: number): void {
    const { rng, solid } = S;
    for (let k = 0; k < count; k++) {
        const dir = k % 2 ? 1 : -1;
        const reach = R + 1.8 + rng() * 2.6;
        const rp = sample(
            [
                [x + dir * R * 0.3, baseY + R * 2.4, 0.2],
                [x + dir * (R + 0.8), baseY + R * 1.2, 0.5],
                [x + dir * (reach * 0.85), baseY + 0.2, 0.7],
                [x + dir * reach, baseY - 1.2, 0.9],
            ],
            9
        );
        solid.tube(rp, (t) => R * 0.38 * (1 - t * 0.7) + 0.08, {
            sides: 7,
            color: (t) => {
                lerpC(_c, S.barkLight, S.barkDark, 0.4);
                lerpC(_c, _c, S.moss, smooth(0.4, 1, t) * 0.55);
                return _c;
            },
        });
    }
}

function giantTreeVines(S: TreeStuff, clusters: Vec3[], count: number, canopy: number, vineLeaf?: number): void {
    const { rng } = S;
    for (let k = 0; k < count; k++) {
        const [cx, cy] = required(clusters[(rng() * clusters.length) | 0], 'clusters[index]');
        vine(S, cx + (rng() - 0.5) * canopy * 1.4, cy - canopy * 0.45, 3 + rng() * 6, 0.4, { leaf: vineLeaf });
    }
}

export function treeStuff(K: Kit, tone: number, seed: number): TreeStuff {
    const pal = K.pal;
    const lightK = tone;
    return {
        rng: makeRandom(seed),
        solid: new Mesher(),
        leaf: new Mesher(),
        leafCols: [
            K.tint(col(pal.dark), 0.1 + lightK).lerp(col('#1a5a48'), 0.5),
            K.tint(col(pal.green), lightK),
            K.tint(col(pal.leaf), lightK * 0.8),
        ],
        barkDark: K.tint(col('#3a2c26'), lightK),
        barkLight: K.tint(col('#7a634a'), lightK),
        moss: K.tint(col(pal.green).lerp(col('#6aa84f'), 0.4), lightK),
        vineCol: K.tint(col('#3f6a3a'), lightK),
    };
}
export function reedClump(S: TreeStuff, x: number, y: number, z: number, height: number, count: number): void {
    const { rng, leaf } = S;
    for (let i = 0; i < count; i++) {
        const a = (rng() - 0.5) * 0.7;
        lerpC(_c, leafCol(S, 0), leafCol(S, 2), rng());
        const h = height * (0.55 + rng() * 0.6);
        leafCard(
            leaf,
            [x + (rng() - 0.5) * 0.9, y, z + rng() * 0.5],
            [Math.sin(a), Math.cos(a), 0],
            [0, 0.25, 1],
            h,
            h * 0.13,
            1,
            _c,
            { segs: 2, bend: 0.14 + rng() * 0.2, sway: 0.7, phase: rng(), dark: 0.6 }
        );
    }
}
