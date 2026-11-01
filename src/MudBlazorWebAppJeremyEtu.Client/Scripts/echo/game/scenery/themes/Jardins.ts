import { Mesher } from '../Mesher.ts';
import { motes, type Kit } from '../Kit.ts';
import type { RampStop } from '../Types.ts';
import { makeRandom } from '../MathUtil.ts';
import { col } from '../Color.ts';
import { canopyCluster, fern, giantTree, treeStuff, vine } from '../Foliage.ts';
import { flatTree, hillBand, shaft } from '../Landscape.ts';
import { rock } from '../Props.ts';

export function buildJardins(K: Kit) {
    const { mats } = K;
    const base: RampStop[] = [
        [0, col('#08242a')],
        [0.2, col('#12525a')],
        [0.4, col('#3c9684')],
        [0.5, col('#86cf9c')],
        [0.6, col('#4fae9c')],
        [0.8, col('#2b7f92')],
        [1, col('#0d3a5c')],
    ];
    const sky = K.layer('sky', 0.08, 0);
    K.gradientQuad(sky, base, -40);
    K.radial(
        sky,
        -39,
        11,
        [
            [0, col('#fff2b8'), 0.62],
            [0.1, col('#ffe097'), 0.5],
            [0.35, col('#ffc760'), 0.26],
            [1, col('#ff9f4a'), 0],
        ],
        { sx: -0.22, sy: 0.27 }
    );
    {
        const b = new Mesher({ lit: false, alpha: true });
        const shafts: [number, number, number][] = [
            [-18, 2.6, 34],
            [-30, 3.4, 40],
            [-43, 2.2, 36],
            [-56, 3.0, 32],
            [-68, 1.8, 28],
        ];
        for (const [ang, w, len] of shafts) {
            const a = (ang * Math.PI) / 180;
            shaft(b, 0, 0, Math.cos(a) * len, Math.sin(a) * len, 1, w * 2.8, col('#ffe7a0'), 0.24, 0);
        }
        K.fixed(sky, b, mats.rays, -38.5, { sx: -0.22, sy: 0.27, order: 1 });
    }

    const far = K.layer('far', 0.2, 0.12, 96);
    {
        const b = new Mesher({ lit: false });
        const rng = makeRandom(31);
        hillBand(b, 96, {
            seed: 3,
            base: -12,
            y: 1.8,
            amp: 3.6,
            freq: 1.5,
            bottom: K.tint(col('#276f70'), 0.15),
            top: K.tint(col('#4a9e8c'), 0.2),
            rim: col('#a8dca6'),
            z: -4,
        });
        hillBand(b, 96, {
            seed: 8,
            base: -12,
            y: 0.4,
            amp: 3.2,
            freq: 1.9,
            bottom: K.tint(col('#1f5f62'), 0.15),
            top: K.tint(col('#3f8e84'), 0.22),
            rim: col('#a6d8a2'),
            z: -2,
        });
        for (let k = 0; k < 7; k++) {
            const x = ((k + 0.5) * 96) / 7 - 48 + (rng() - 0.5) * 5;
            flatTree(
                b,
                x,
                -6,
                12 + rng() * 9,
                0.55 + rng() * 0.3,
                5,
                rng,
                K.tint(col('#2a6a64'), 0.3),
                K.tint(col('#2f7c70'), 0.28),
                K.tint(col('#7cc294'), 0.25),
                0
            );
        }
        K.periodic(far, b, mats.flat, -34);
    }
    {
        const haze = K.layer('haze-far', 0.2, 0.2, 0);
        K.gradientQuad(
            haze,
            [
                [0.3, col('#6fc0a0'), 0.0],
                [0.48, col('#8cd0a0'), 0.16],
                [0.7, col('#6fc0a0'), 0.0],
            ],
            -30,
            mats.haze,
            true
        );
    }

    const mid = K.layer('mid', 0.45, 0.3, 84);
    {
        const S = treeStuff(K, 0.34, 4242);
        const rng = S.rng;
        for (const x of [-29, 3, 30])
            giantTree(S, x + (rng() - 0.5) * 6, -7, 26, 1.1, {
                canopy: 4.4,
                leaves: 70,
                limbs: 2,
                vines: 2,
                reach: 6,
                lean: 7,
                leafLen: 1.35,
                roots: 2,
            });
        // low bushes behind the ground line
        for (let k = 0; k < 9; k++)
            canopyCluster(
                S,
                ((k + 0.5) * 84) / 9 - 42 + (rng() - 0.5) * 6,
                -1 - rng() * 1.4,
                0,
                2.2 + rng() * 1.1,
                46,
                { len: 1.0 }
            );
        K.periodic(mid, S.solid, mats.solid, -24);
        K.periodic(mid, S.leaf, mats.leaf, -24);
    }
    {
        const b = new Mesher({ lit: false, alpha: true });
        const bars: [number, number][] = [
            [-26, 4.8],
            [-4, 3.6],
            [18, 5.2],
            [38, 3.2],
        ];
        for (const [x, w] of bars) shaft(b, x, 22, x + 15, -9, 1.6, w * 1.6, col('#ffecab'), 0.2, 0.0);
        K.periodic(mid, b, mats.rays, -22, 2);
    }

    const near = K.layer('near', 0.75, 0.5, 96);
    {
        const S = treeStuff(K, 0.08, 9191);
        const rng = S.rng;
        for (const x of [-25, 23])
            giantTree(S, x + (rng() - 0.5) * 4, -8, 34, 1.75, {
                canopy: 6.6,
                leaves: 120,
                limbs: 4,
                vines: 7,
                reach: 8.5,
                lean: 9,
                leafLen: 2.0,
                roots: 4,
                vineLeaf: 0.8,
            });
        for (const x of [-4, 45])
            for (let k = 0; k < 3; k++)
                vine(S, x + (rng() - 0.5) * 12, 17 + rng() * 3, 4 + rng() * 6, 0.5, { r: 0.06, leaf: 0.8 });
        K.periodic(near, S.solid, mats.solid, -8);
        K.periodic(near, S.leaf, mats.leaf, -8);
    }
    {
        const haze = K.layer('mist-near', 0.6, 0.35, 0);
        K.gradientQuad(
            haze,
            [
                [0, col('#0a3036'), 0.6],
                [0.2, col('#1f6a68'), 0.3],
                [0.4, col('#5fb596'), 0.08],
                [0.55, col('#5fb596'), 0.0],
            ],
            -12,
            mats.haze,
            true
        );
    }
    motes(K, 70, { color: '#ffe9a0', size: 0.14, drift: 0.5, rise: 0.4, z: -4, seed: 5, parallax: 0.85 });

    const fg = K.layer('foreground', 1.3, 0, 56);
    const fgBottom = K.anchor(fg, 'bottom');
    const fgTop = K.anchor(fg, 'top');
    {
        const S = treeStuff(K, -0.2, 777);
        const rng = S.rng;
        S.leafCols = [col('#0a3036'), col('#1a5a4a'), col('#3c8a60')];
        const B = { ...S, solid: new Mesher(), leaf: new Mesher() };
        const T = { ...S, solid: new Mesher(), leaf: new Mesher() };
        for (let k = 0; k < 8; k++)
            fern(B, ((k + 0.5) * 56) / 8 - 28 + (rng() - 0.5) * 3, -0.2, 0, 1.9 + rng() * 1.3, 8, 0.45);
        for (let k = 0; k < 6; k++)
            rock(
                B.solid,
                ((k + 0.3) * 56) / 6 - 28 + rng() * 3,
                -0.1,
                0.4,
                0.9 + rng() * 0.8,
                0.55 + rng() * 0.4,
                0.8,
                { stone: [col('#08201f'), col('#0c2a28')], moss: col('#1b5a40') },
                rng,
                0.5
            );
        for (let k = 0; k < 7; k++) {
            const x = ((k + 0.5) * 56) / 7 - 28 + (rng() - 0.5) * 4;
            canopyCluster(T, x, 0.5, 0, 2.2 + rng() * 1.2, 26, { len: 1.5, sy: 0.7 });
            vine(T, x + (rng() - 0.5) * 3, 0.6, 1.4 + rng() * 1.4, 0, { r: 0.05, leaf: 0.9 });
        }
        K.periodic(fg, B.solid, mats.solid, 6.8, 0, fgBottom);
        K.periodic(fg, B.leaf, mats.leaf, 6.8, 0, fgBottom);
        K.periodic(fg, T.solid, mats.solid, 6.8, 0, fgTop);
        K.periodic(fg, T.leaf, mats.leaf, 6.8, 0, fgTop);
    }
}
