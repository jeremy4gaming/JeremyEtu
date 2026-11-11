import { Mesher } from '../Mesher.ts';
import { motes, type Kit } from '../Kit.ts';
import * as THREE from 'three/webgpu';
import { makeRandom, mix, noise2, sample } from '../MathUtil.ts';
import { _c, col, lerpC, ramp } from '../Color.ts';
import { leafCard, reedClump, treeStuff } from '../Foliage.ts';
import { cloud, hillBand, shaft } from '../Landscape.ts';
import { arcade, copperColor, drape, lamp, spinner, tower, wheel } from '../Architecture.ts';
import { rock } from '../Props.ts';
import { place, sharedGeo } from '../Geometry.ts';
import type { Rng, Vec3 } from '../Types.ts';
import { required } from '../../../../shared/required.ts';

export function buildMarees(K: Kit) {
    const rng = makeRandom(555);
    buildMareesSky(K, rng);
    buildMareesFar(K, rng);
    buildMareesMid(K, rng);
    buildMareesSea(K);
    buildMareesNear(K, rng);
    motes(K, 60, { color: '#ffe2b0', size: 0.12, drift: 0.7, rise: 0.3, z: -4, seed: 9, parallax: 0.85 });
    buildMareesFore(K, rng);
}

function buildMareesSky(K: Kit, rng: Rng): void {
    const { mats } = K;
    const sky = K.layer('sky', 0.08, 0, 100);
    K.gradientQuad(
        sky,
        [
            [0, col('#0d3f4a')],
            [0.22, col('#2b8e94')],
            [0.4, col('#8fd8c6')],
            [0.495, col('#ffe0aa')],
            [0.58, col('#ffc58c')],
            [0.72, col('#68bcc8')],
            [0.9, col('#2b80a2')],
            [1, col('#14507c')],
        ],
        -40
    );
    K.radial(
        sky,
        -39,
        9,
        [
            [0, col('#ffeab8'), 0.7],
            [0.1, col('#ffd896'), 0.5],
            [0.35, col('#ffb870'), 0.2],
            [1, col('#ff9858'), 0],
        ],
        { sx: -0.2, sy: 0.04 }
    );
    {
        const b = new Mesher({ lit: false, alpha: true });
        for (let k = 0; k < 5; k++)
            cloud(
                b,
                ((k + 0.5) * 100) / 5 - 50 + (rng() - 0.5) * 6,
                3.5 + rng() * 6,
                11 + rng() * 8,
                1.6 + rng(),
                col(k % 2 ? '#ffd6c0' : '#fff0dc'),
                0.42,
                rng
            );
        K.periodic(sky, b, mats.glow, -38.5);
    }
    {
        const b = new Mesher({ lit: false, alpha: true });
        const shafts: [number, number, number][] = [
            [-24, 2.4, 34],
            [-38, 3.2, 40],
            [-52, 2.0, 32],
        ];
        for (const [ang, w, len] of shafts) {
            const a = (ang * Math.PI) / 180;
            shaft(b, 0, 0, Math.cos(a) * len, Math.sin(a) * len, 1, w * 2.4, col('#ffe0a8'), 0.14, 0);
        }
        K.fixed(sky, b, mats.rays, -38.4, { sx: -0.2, sy: 0.04, order: 1 });
    }
}

function buildMareesFar(K: Kit, rng: Rng): void {
    const { mats } = K;
    const far = K.layer('far', 0.2, 0.1, 110);
    {
        const b = new Mesher({ lit: false });
        const warm = col('#ffcfa6');
        const tone = {
            light: K.tint(col('#f6cfa6'), 0.4, warm),
            mid: K.tint(col('#e0a074'), 0.42, warm),
            dark: K.tint(col('#c27a62'), 0.45, warm),
            shade: K.tint(col('#8a5a60'), 0.4, warm),
        };
        hillBand(b, 110, {
            seed: 12,
            base: -12,
            y: 0.4,
            amp: 1.3,
            freq: 2.2,
            bottom: K.tint(col('#5fa2a0'), 0.4),
            top: K.tint(col('#9fd0bc'), 0.5),
            rim: col('#e6f2c4'),
            z: -6,
        });
        arcade(b, -50, -3, 6, 5.4, 1.6, 9, 1.2, tone);
        arcade(b, 8, -3, 5, 5.4, 1.6, 9, 1.2, tone);
        for (const x of [-4, 52]) tower(b, x, -3, 12, 1.5, tone, K.tint(col('#7fb8a4'), 0.4), false);
        for (let k = 0; k < 3; k++) {
            const x = ((k + 0.5) * 110) / 3 - 55 + rng() * 6;
            b.grid(1, 1, (_i, _j, u, v, g) => {
                g.x = x + (u - 0.5) * 2.4 * (1 - v);
                g.y = 0.9 + v * 3.2;
                g.z = -3;
                g.c = col('#fff1dc').lerp(K.mist, 0.3);
            });
        }
        K.periodic(far, b, mats.flat, -34);
    }
    {
        const haze = K.layer('haze-far', 0.2, 0.2, 0);
        K.gradientQuad(
            haze,
            [
                [0.3, col('#ffd7b0'), 0.0],
                [0.5, col('#ffe0b0'), 0.36],
                [0.62, col('#ffd0a0'), 0.0],
            ],
            -31,
            mats.haze,
            true
        );
    }
}

function buildMareesMid(K: Kit, rng: Rng): void {
    const { mats } = K;
    const mid = K.layer('mid', 0.45, 0.3, 84);
    {
        const S = treeStuff(K, 0.3, 612);
        S.leafCols = [K.tint(col('#2f6f5f'), 0.25), K.tint(col('#5fa585'), 0.25), K.tint(col('#c1ca82'), 0.22)];
        const tone = {
            light: K.tint(col('#f4c892'), 0.28),
            mid: K.tint(col('#d98a56'), 0.3),
            dark: K.tint(col('#a9573a'), 0.32),
            shade: K.tint(col('#6a3836'), 0.3),
        };
        arcade(S.solid, -40, -3, 5, 6.2, 1.7, 13, 2.4, tone);
        arcade(S.solid, 8, -3, 3, 6.2, 1.7, 13, 2.4, tone);
        tower(S.solid, -44, -3, 18, 2.1, tone, K.tint(col('#4fa58f'), 0.2));
        tower(S.solid, 38, -3, 15, 1.8, tone, K.tint(col('#e08a52'), 0.2));
        for (let k = 0; k < 8; k++)
            reedClump(S, ((k + 0.5) * 84) / 8 - 42 + (rng() - 0.5) * 5, -2, 0, 3 + rng() * 1.6, 12);
        K.periodic(mid, S.solid, mats.solid, -22);
        K.periodic(mid, S.leaf, mats.leaf, -22);
        const wheels = new Mesher();
        wheel(wheels, 4.6, 11);
        spinner(K, mid, wheels, mats.solid, [[0, 4.4, 1]], -20, 0.22);
    }
}

function buildMareesSea(K: Kit): void {
    const { mats } = K;
    const sea = K.layer('sea', 0.55, 0.4, 66);
    {
        const b = new Mesher({ lit: false });
        const P = 66;
        const top = 2.3;
        b.grid(44, 6, (_i, j, u, v, g) => {
            const x = (u - 0.5) * P;
            g.x = x;
            g.y = mix(-14, top + (v === 1 ? 0 : 0), v) + (j === 6 ? Math.sin(x * 0.9) * 0.05 : 0);
            g.z = 0;
            ramp(
                _c,
                [
                    [0, col('#0b3946')],
                    [0.5, col('#17707d')],
                    [0.85, col('#2fb1ad')],
                    [1, col('#8fe6d2')],
                ],
                v
            );
            g.c = _c;
            g.sway = j === 6 ? 1 : 0;
            g.phase = ((x / P + 0.5) * 3) % 1;
        });
        K.periodic(sea, b, mats.sea, -12);
        const s = new Mesher({ lit: false, alpha: true });
        const tile = 7;
        s.grid(1, 1, (_i, _j, u, v, g) => {
            g.x = (u - 0.5) * P;
            g.y = mix(-3.5, top - 0.15, v);
            g.z = 0;
            g.tu = (u * P) / tile;
            g.tv = ((v * 5.8) / tile) * 1.5;
            g.c = col('#8fdcd4');
            g.a = 1;
        });
        K.periodic(sea, s, mats.water, -11.8, 3);
        K.ticks.push((t, calm) => {
            mats.shimmer.offset.set(calm ? 0 : t * 0.012, calm ? 0 : Math.sin(t * 0.3) * 0.02);
        });
    }
    {
        const haze = K.layer('mist-sea', 0.6, 0.35, 0);
        K.gradientQuad(
            haze,
            [
                [0.22, col('#fff0d6'), 0.0],
                [0.4, col('#ffe9c8'), 0.22],
                [0.52, col('#fff4dc'), 0.3],
                [0.64, col('#ffe9c8'), 0.0],
            ],
            -10.5,
            mats.haze,
            true
        );
    }
}

function buildMareesNear(K: Kit, rng: Rng): void {
    const { mats } = K;
    const near = K.layer('near', 0.75, 0.5, 96);
    {
        const S = treeStuff(K, 0.06, 818);
        S.leafCols = [col('#1d5b52'), col('#3b8a6e'), col('#bfcf7e')];
        const wood = (px: number, py: number): THREE.Color =>
            lerpC(_c, col('#3d2a1f'), col('#7a5436'), noise2(px * 2.1, py * 0.4, 2) * 0.8);
        const xs = [-34, -12, 14, 38];
        for (const x of xs) {
            const h = 12 + rng() * 5;
            S.solid.tube(
                sample(
                    [
                        [x, -8, 0],
                        [x + 0.2, -8 + h / 2, 0],
                        [x, -8 + h, 0],
                    ],
                    6
                ),
                (t) => 0.62 * (1 - 0.18 * t),
                {
                    sides: 10,
                    color: (_t, _a, _dx, _dy, _dz, p) => wood(p[0], p[1]),
                    bump: (a) => 1 + 0.04 * Math.sin(a * 7),
                }
            );
            for (const u of [0.35, 0.7])
                S.solid.geo(
                    sharedGeo('cyl14', () => new THREE.CylinderGeometry(0.82, 1, 1, 14, 1, false)),
                    place(x, -8 + h * u, 0, 0, 0, 0, 0.78, 0.34, 0.78),
                    (px, py) => copperColor(_c, 6, px, py)
                );
            S.solid.sphere(x, -8 + h + 0.15, 0, 0.8, 0.32, 0.8, { seg: 10, rings: 4, color: col('#5a3d28') });
        }
        for (let k = 0; k < xs.length; k++) {
            const x1 = required(xs[k], 'xs[k]');
            const x2 = k + 1 < xs.length ? required(xs[k + 1], 'xs[k + 1]') : required(xs[0], 'xs[0]') + 96;
            const y1 = 3.6 + (k % 2) * 1.4;
            const mx = (x1 + x2) / 2;
            const pts: Vec3[] = [];
            for (let i = 0; i <= 12; i++) {
                const t = i / 12;
                pts.push([mix(x1, x2, t), y1 - Math.sin(t * Math.PI) * 1.4, 0.3]);
            }
            S.solid.tube(pts, 0.05, { sides: 4, sway: (t) => Math.sin(t * Math.PI), color: col('#8a6a46') });
            lamp(S.solid, mx, y1 - 1.4, 0.8, col('#ffc875'));
            drape(S.solid, mix(x1, x2, 0.25), y1 - 0.5, 1.4, 2.4, col('#c85a3a'), col('#f3d9b0'), k);
        }
        for (let k = 0; k < 12; k++)
            reedClump(S, ((k + 0.5) * 96) / 12 - 48 + (rng() - 0.5) * 6, -1.5 - rng(), 0, 2.4 + rng() * 2, 14);
        for (let k = 0; k < 2; k++) {
            const x = -3 + k * 50;
            for (let r = 0; r < 3; r++) {
                const px = x + (r - 1) * 3.6;
                S.solid.tube(
                    sample(
                        [
                            [px, 17, 0],
                            [px + 0.4, 14, 0],
                            [px - 0.3, 11, 0],
                            [px + 0.2, 8, 0],
                        ],
                        8
                    ),
                    0.07,
                    { sides: 4, sway: (t) => t, color: col('#5d3e2a') }
                );
            }
        }
        K.periodic(near, S.solid, mats.solid, -8);
        K.periodic(near, S.leaf, mats.leaf, -8);
        const wheels = new Mesher();
        wheel(wheels, 6.2, 31);
        spinner(K, near, wheels, mats.solid, [[4, 6.5, -1]], -9, 0.17);
    }
}

function buildMareesFore(K: Kit, rng: Rng): void {
    const { mats } = K;
    const fg = K.layer('foreground', 1.3, 0, 56);
    const fgBottom = K.anchor(fg, 'bottom');
    const fgTop = K.anchor(fg, 'top');
    {
        const S = treeStuff(K, -0.2, 313);
        S.leafCols = [col('#04171a'), col('#0b2e2b'), col('#1a5546')];
        const B = { ...S, solid: new Mesher(), leaf: new Mesher() };
        const T = { ...S, solid: new Mesher(), leaf: new Mesher() };
        for (let k = 0; k < 9; k++)
            reedClump(B, ((k + 0.5) * 56) / 9 - 28 + (rng() - 0.5) * 4, -0.3, 0, 2.2 + rng() * 1.4, 10);
        for (let k = 0; k < 3; k++)
            rock(
                B.solid,
                k * 19 - 24 + rng() * 5,
                -0.2,
                0.3,
                1.2 + rng(),
                0.6 + rng() * 0.3,
                0.8,
                { stone: [col('#1a1c20'), col('#232a2d')], moss: col('#15473a') },
                rng,
                0.5
            );
        for (let k = 0; k < 5; k++) {
            const x = ((k + 0.5) * 56) / 5 - 28 + (rng() - 0.5) * 4;
            for (let l = 0; l < 3; l++) {
                const a = (l - 1) * 0.6 + (rng() - 0.5) * 0.5;
                lerpC(_c, col('#0c3330'), col('#1f6a58'), rng());
                leafCard(
                    T.leaf,
                    [x, 0.4, 0],
                    [Math.sin(a), -Math.cos(a), 0.1],
                    [0, 0.2, 1],
                    1.7 + rng() * 1.1,
                    0.62,
                    1,
                    _c,
                    { segs: 2, bend: -0.2, sway: 0.5, phase: rng(), dark: 0.6, glow: 0.1 }
                );
            }
        }
        K.periodic(fg, B.solid, mats.solid, 6.8, 0, fgBottom);
        K.periodic(fg, B.leaf, mats.leaf, 6.8, 0, fgBottom);
        K.periodic(fg, T.leaf, mats.leaf, 6.8, 0, fgTop);
    }
}
