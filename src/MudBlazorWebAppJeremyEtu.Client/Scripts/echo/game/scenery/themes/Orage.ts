import { Mesher } from '../Mesher.ts';
import { motes, type Kit } from '../Kit.ts';
import type * as THREE from 'three/webgpu';
import type { Rng } from '../Types.ts';
import { makeRandom } from '../MathUtil.ts';
import { col } from '../Color.ts';
import { aurora, island, peaks, stars } from '../Landscape.ts';
import { spire, crystal } from '../Props.ts';
import { required } from '../../../../shared/required.ts';

export function buildOrage(K: Kit) {
    const rng = makeRandom(8080);
    buildOrageSky(K, rng);
    buildOrageFar(K, rng);
    buildOrageMid(K, rng);
    buildOrageNear(K, rng);
    motes(K, 70, { color: '#9fe6ff', size: 0.12, drift: 0.4, rise: 0.5, z: -4, seed: 3, parallax: 0.85 });
    buildOrageFore(K, rng);
}

function buildOrageSky(K: Kit, rng: Rng): void {
    const { mats } = K;
    const sky = K.layer('sky', 0.08, 0, 90);
    K.gradientQuad(
        sky,
        [
            [0, col('#0a1030')],
            [0.22, col('#1a2564')],
            [0.42, col('#403b8c')],
            [0.52, col('#7a559e')],
            [0.62, col('#3b3a88')],
            [0.8, col('#1b2468')],
            [1, col('#080c2a')],
        ],
        -40
    );
    K.radial(
        sky,
        -39,
        8,
        [
            [0, col('#e4efff'), 0.95],
            [0.22, col('#d6e6ff'), 0.95],
            [0.27, col('#b4cffb'), 0.5],
            [0.5, col('#7f9cf5'), 0.16],
            [1, col('#5b6df0'), 0],
        ],
        { sx: 0.24, sy: 0.27 }
    );
    stars(K, sky, 250, rng, 90);
    {
        const b = new Mesher({ lit: false, alpha: true });
        for (let k = 0; k < 3; k++)
            aurora(
                b,
                -45 + k * 30,
                34,
                4 + (k % 2) * 3,
                8 + k,
                k * 3.1,
                col(k === 1 ? '#7aa8ff' : '#6dffc0'),
                col(k === 2 ? '#ff7ad6' : '#a46bff')
            );
        K.periodic(sky, b, mats.ribbon, -39.2, 1);
    }
}

function buildOrageFar(K: Kit, rng: Rng): void {
    const { mats } = K;
    const far = K.layer('far', 0.2, 0.1, 110);
    {
        const b = new Mesher({ lit: false });
        peaks(b, 110, {
            seed: 21,
            base: -12,
            y: -0.5,
            amp: 3.4,
            freq: 2.2,
            bottom: K.tint(col('#242c6c'), 0.25),
            top: K.tint(col('#4a54a2'), 0.35),
            rim: col('#9fb8ff'),
            z: -6,
        });
        peaks(b, 110, {
            seed: 34,
            base: -12,
            y: -2,
            amp: 2.6,
            freq: 2.9,
            bottom: K.tint(col('#1b2258'), 0.2),
            top: K.tint(col('#37428e'), 0.3),
            rim: col('#7f9cf0'),
            z: -3,
        });
        for (let k = 0; k < 9; k++) {
            const x = ((k + 0.5) * 110) / 9 - 55 + (rng() - 0.5) * 5;
            const h = 5 + rng() * 9;
            spire(
                b,
                x,
                -3,
                -1,
                h,
                0.5 + rng() * 0.7,
                (rng() - 0.5) * 0.3,
                K.tint(col('#2a3a8a'), 0.3),
                K.tint(col('#7fd9ff'), 0.25),
                K.tint(col('#a8f0ff'), 0.2)
            );
        }
        for (let k = 0; k < 4; k++) {
            const F = new Mesher({ lit: false });
            island(
                F,
                ((k + 0.5) * 110) / 4 - 55 + (rng() - 0.5) * 8,
                5 + rng() * 5,
                0,
                2.2 + rng() * 1.6,
                1.6 + rng(),
                rng,
                {
                    rockLow: K.tint(col('#252e66'), 0.3),
                    rockHigh: K.tint(col('#3f4c92'), 0.3),
                    top: K.tint(col('#8fb8d8'), 0.3),
                }
            );
            b.append(F);
        }
        K.periodic(far, b, mats.flat, -34);
    }
    {
        const haze = K.layer('haze-far', 0.2, 0.2, 0);
        K.gradientQuad(
            haze,
            [
                [0.25, col('#7e6cc8'), 0.0],
                [0.48, col('#a384d8'), 0.3],
                [0.62, col('#6a62c4'), 0.0],
            ],
            -30,
            mats.haze,
            true
        );
    }
}

function buildOrageMid(K: Kit, rng: Rng): void {
    const { mats } = K;
    const mid = K.layer('mid', 0.45, 0.3, 84);
    {
        const S = { solid: new Mesher(), glassM: new Mesher(), floating: new Mesher() };
        const icy: [THREE.Color, THREE.Color][] = [
            [col('#0c1a52'), col('#4ab0f0')],
            [col('#1c1058'), col('#a07af0')],
            [col('#0a3560'), col('#52d8d0')],
        ];
        for (const cx of [-28, 24])
            for (let k = 0; k < 3; k++) {
                const [c0, c1] = required(icy[(rng() * icy.length) | 0], 'icy[index]');
                const h = (k === 1 ? 15 : 7) + rng() * 4;
                spire(
                    S.glassM,
                    cx + (k - 1) * 2.4 + (rng() - 0.5),
                    -5,
                    -0.4 + rng() * 0.8,
                    h,
                    0.7 + rng() * 0.5,
                    (k - 1.5) * 0.08 + (rng() - 0.5) * 0.12,
                    K.tint(c0, 0.18),
                    K.tint(c1, 0.15),
                    K.tint(col('#9fe8ff'), 0.12)
                );
            }
        const floats: [number, number, number][] = [
            [-14, 8.5, 3.6],
            [17, 11, 3],
            [41, 7, 2.6],
        ];
        for (const [x, y, rx] of floats) {
            S.floating.phaseAdd = rng();
            S.floating.swayAdd = 1;
            island(S.floating, x, y, 0, rx, 2.4, rng, {
                rockLow: col('#2a3478'),
                rockHigh: col('#4a5aa8'),
                top: col('#c5e4e0'),
            });
            for (let c = 0; c < 3; c++)
                spire(
                    S.floating,
                    x + (c - 1) * 0.7,
                    y + 0.5,
                    (c - 1) * 0.3,
                    1.4 + rng() * 1.6,
                    0.25 + rng() * 0.15,
                    (c - 1) * 0.3,
                    col('#2c4aa8'),
                    col('#8ff0ff'),
                    col('#c5faff')
                );
            spire(S.floating, x + 0.6, y - 1.5, 0.2, 2.2, 0.3, Math.PI, col('#3a2c92'), col('#b78bff'), col('#d9c5ff'));
            S.floating.swayAdd = 0;
            S.floating.phaseAdd = 0;
        }
        K.periodic(mid, S.glassM, mats.glass, -22);
        K.periodic(mid, S.floating, mats.floating, -22);
    }
    {
        const haze = K.layer('mist-low', 0.5, 0.35, 0);
        K.gradientQuad(
            haze,
            [
                [0, col('#10143c'), 0.7],
                [0.2, col('#3a4a96'), 0.35],
                [0.4, col('#8ea0e0'), 0.12],
                [0.55, col('#a8b8f0'), 0.0],
            ],
            -14,
            mats.haze,
            true
        );
    }
}

function buildOrageNear(K: Kit, rng: Rng): void {
    const { mats } = K;
    const near = K.layer('near', 0.75, 0.5, 96);
    {
        const S = { glassM: new Mesher(), floating: new Mesher() };
        const icy: [THREE.Color, THREE.Color][] = [
            [col('#0a1850'), col('#44a8ee')],
            [col('#1a1056'), col('#9a72f0')],
        ];
        const clusters: [number, number][] = [
            [-26, 3],
            [31, 1],
        ];
        for (const [cx, n] of clusters)
            for (let k = 0; k < n; k++) {
                const [c0, c1] = required(icy[(k + (cx > 0 ? 1 : 0)) % 2], 'icy[index]');
                spire(
                    S.glassM,
                    cx + (k - (n - 1) / 2) * 3.6 + (rng() - 0.5),
                    -8,
                    -0.5,
                    (k === 1 || n === 1 ? 27 : 15) + rng() * 4,
                    1.1 + rng() * 0.5,
                    (k - 1) * 0.06,
                    c0,
                    c1,
                    col('#aef4ff')
                );
            }
        const islands: [number, number, number][] = [
            [0, 13, 4.4],
            [50, 15, 3.6],
        ];
        for (const [x, y, rx] of islands) {
            S.floating.phaseAdd = rng();
            S.floating.swayAdd = 1;
            island(S.floating, x, y, 0, rx, 3, rng, {
                rockLow: col('#1c2358'),
                rockHigh: col('#3c4a98'),
                top: col('#cfeee8'),
            });
            for (let c = 0; c < 4; c++)
                spire(
                    S.floating,
                    x + (c - 1.5) * 0.9,
                    y + 0.6,
                    (c - 1.5) * 0.3,
                    2 + rng() * 2.4,
                    0.35 + rng() * 0.2,
                    (c - 1.5) * 0.18,
                    col('#2744a0'),
                    col('#7ff3ff'),
                    col('#d0fbff')
                );
            spire(S.floating, x, y - 2.2, 0.2, 3.4, 0.4, Math.PI, col('#35238a'), col('#c29aff'), col('#e5d4ff'));
            S.floating.swayAdd = 0;
            S.floating.phaseAdd = 0;
        }
        K.periodic(near, S.glassM, mats.glass, -8);
        K.periodic(near, S.floating, mats.floating, -8);
    }
}

function buildOrageFore(K: Kit, rng: Rng): void {
    const { mats } = K;
    const fg = K.layer('foreground', 1.3, 0, 56);
    const fgBottom = K.anchor(fg, 'bottom');
    const fgTop = K.anchor(fg, 'top');
    {
        const B = new Mesher();
        const T = new Mesher();
        const dark = col('#04061c');
        const glint = col('#1c2f78');
        for (let k = 0; k < 9; k++) {
            const x = ((k + 0.5) * 56) / 9 - 28 + (rng() - 0.5) * 3;
            for (let c = 0; c < 3; c++)
                crystal(
                    B,
                    x + (c - 1) * 0.5,
                    -0.4,
                    0.2 * c,
                    1.1 + rng() * 1.5,
                    0.28 + rng() * 0.2,
                    (c - 1) * 0.28 + (rng() - 0.5) * 0.2,
                    dark,
                    glint,
                    0.5
                );
        }
        for (let k = 0; k < 6; k++) {
            const x = ((k + 0.5) * 56) / 6 - 28 + (rng() - 0.5) * 4;
            for (let c = 0; c < 3; c++)
                crystal(
                    T,
                    x + (c - 1) * 0.6,
                    0.4,
                    0.2 * c,
                    1.0 + rng() * 1.6,
                    0.26 + rng() * 0.2,
                    Math.PI + (c - 1) * 0.26,
                    dark,
                    glint,
                    0.5
                );
        }
        K.periodic(fg, B, mats.glass, 6.8, 0, fgBottom);
        K.periodic(fg, T, mats.glass, 6.8, 0, fgTop);
    }
}
