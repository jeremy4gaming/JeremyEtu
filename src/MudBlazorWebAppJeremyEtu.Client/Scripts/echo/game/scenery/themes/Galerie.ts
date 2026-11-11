import * as THREE from 'three/webgpu';
import { Mesher } from '../Mesher.ts';
import { motes, type Kit } from '../Kit.ts';
import type { GoldTone, Rng } from '../Types.ts';
import { makeRandom, mix, smooth } from '../MathUtil.ts';
import { _c, col, lerpC } from '../Color.ts';
import { fern, treeStuff, vine } from '../Foliage.ts';
import { archRib, column, drape, halo, lamp } from '../Architecture.ts';
import { shaft } from '../Landscape.ts';

export function buildGalerie(K: Kit) {
    const rng = makeRandom(1717);
    const stone = {
        light: col('#e9cf94'),
        mid: col('#a98a5c'),
        dark: col('#5f4a34'),
        gold: col('#f0c565'),
        shade: col('#2b2018'),
    };
    buildGalerieSky(K);
    buildGalerieFar(K);
    buildGalerieMid(K, rng, stone);
    buildGalerieNear(K, rng, stone);
    motes(K, 90, { color: '#ffdca0', size: 0.09, drift: 0.25, rise: 0.25, z: -3, seed: 17, parallax: 0.85 });
    buildGalerieFore(K, rng);
}

function buildGalerieSky(K: Kit): void {
    const { mats } = K;
    const sky = K.layer('sky', 0.08, 0, 60);
    K.gradientQuad(
        sky,
        [
            [0, col('#070e0d')],
            [0.25, col('#122420')],
            [0.5, col('#25382b')],
            [0.7, col('#322f24')],
            [1, col('#09130f')],
        ],
        -40
    );
    K.radial(
        sky,
        -39,
        15,
        [
            [0, col('#ffe3a0'), 0.55],
            [0.3, col('#ffc470'), 0.28],
            [1, col('#ff9a50'), 0],
        ],
        { sx: -0.12, sy: 0.18 },
        mats.glow,
        1.6,
        1
    );
    {
        const b = new Mesher({ lit: false });
        const xs = [-22.5, -7.5, 7.5, 22.5];
        const wood = col('#4d3320');
        b.grid(1, 4, (_i, _j, u, v, g) => {
            g.x = (u - 0.5) * 60;
            g.y = mix(-12, 3.4, v);
            g.z = 0.2;
            lerpC(_c, col('#1c120c'), col('#4a2e1b'), smooth(0.35, 1, v));
            g.c = _c;
        });
        for (let px = -28.5; px < 30; px += 3.75) {
            b.grid(1, 1, (_i, _j, u, v, g) => {
                g.x = px + (u - 0.5) * 2.7;
                g.y = mix(0.3, 3.0, v);
                g.z = 0.25;
                g.c = _c.set('#7d5430');
            });
            b.grid(1, 3, (_i, _j, u, v, g) => {
                g.x = px + (u - 0.5) * 2.3;
                g.y = mix(0.5, 2.8, v);
                g.z = 0.3;
                lerpC(_c, col('#2a170e'), col('#4d301c'), v);
                g.c = _c;
            });
        }
        b.grid(1, 1, (_i, _j, u, v, g) => {
            g.x = (u - 0.5) * 60;
            g.y = mix(3.3, 3.75, v);
            g.z = 0.35;
            g.c = _c.set('#e0b458');
        });
        for (const wx of xs) {
            const W = 2.2;
            const H0 = -2;
            const H1 = 8.6;
            const frame = new THREE.Shape();
            frame.moveTo(wx - W, H0);
            frame.lineTo(wx + W, H0);
            frame.lineTo(wx + W, H1);
            frame.absarc(wx, H1, W, 0, Math.PI, false);
            frame.lineTo(wx - W, H0);
            const glass = new THREE.ExtrudeGeometry(frame, { depth: 0.1, bevelEnabled: false, curveSegments: 12 });
            b.geo(glass, new THREE.Matrix4().makeTranslation(0, 0, 0), (x, y, _z, _nx, _ny, nz) => {
                const glowV = smooth(-2, 11, y);
                lerpC(_c, col('#e0a050'), col('#fff0bc'), glowV);
                lerpC(_c, _c, col('#fffbe0'), smooth(2, 0, Math.abs(x - wx)) * 0.3);
                return nz > 0.5 ? _c : _c.set('#5a3d24');
            });
            glass.dispose();
            b.grid(1, 1, (_i, _j, u, v, g) => {
                g.x = wx + (u - 0.5) * 0.12;
                g.y = mix(-2, 10.8, v);
                g.z = 0.2;
                g.c = wood;
            });
            for (const my of [1.6, 5, 8])
                b.grid(1, 1, (_i, _j, u, v, g) => {
                    g.x = wx + (u - 0.5) * 4.4;
                    g.y = my + (v - 0.5) * 0.14;
                    g.z = 0.2;
                    g.c = wood;
                });
            b.grid(1, 1, (_i, _j, u, v, g) => {
                g.x = wx + (u - 0.5) * 5.8;
                g.y = mix(-2.2, -1.7, v);
                g.z = 0.12;
                g.c = _c.set('#7a5630');
            });
        }
        for (const px of [-30, -15, 0, 15, 30]) {
            b.grid(1, 4, (_i, _j, u, v, g) => {
                g.x = px + (u - 0.5) * 1.1;
                g.y = mix(3.7, 12.6, v);
                g.z = 0.1;
                lerpC(_c, col('#35291d'), col('#5a4630'), 0.5 + 0.4 * u);
                g.c = _c;
            });
            b.grid(1, 1, (_i, _j, u, v, g) => {
                g.x = px + (u - 0.5) * 1.6;
                g.y = mix(12.4, 13, v);
                g.z = 0.15;
                g.c = _c.set('#d8aa52');
            });
        }
        const frames: [number, number, number, number][] = [
            [-15, 7.6, 3.2, 2.7],
            [0, 6.6, 3.4, 4.2],
            [15, 7.6, 3.2, 2.7],
            [30, 6.6, 3.4, 4.2],
            [-30, 6.6, 3.4, 4.2],
        ];
        for (const [fx, fy, fw, fh] of frames) {
            b.grid(1, 1, (_i, _j, u, v, g) => {
                g.x = fx + (u - 0.5) * (fw + 0.5);
                g.y = fy + (v - 0.5) * (fh + 0.5);
                g.z = 0.25;
                g.c = _c.set('#c99a46');
            });
            b.grid(1, 4, (_i, _j, u, v, g) => {
                g.x = fx + (u - 0.5) * fw;
                g.y = fy + (v - 0.5) * fh;
                g.z = 0.3;
                lerpC(_c, col('#1d2a2a'), col('#7a6a3c'), smooth(0.2, 1, v) * (0.5 + 0.5 * u));
                g.c = _c;
            });
        }
        K.periodic(sky, b, mats.flat, -38);
    }
    {
        const b = new Mesher({ lit: false, alpha: true });
        const shafts: [number, number][] = [
            [-0.8, 1.3],
            [0.5, 1.7],
        ];
        for (const wx of [-22.5, -7.5, 7.5, 22.5])
            for (const [dx, w] of shafts)
                shaft(b, wx + dx, 6, wx + dx + 9 + dx, -16, w * 1.0, w * 2.6, col('#ffe0a0'), 0.16, 0.0);
        K.periodic(sky, b, mats.rays, -37.5, 1);
    }
}

function buildGalerieFar(K: Kit): void {
    const { mats } = K;
    const far = K.layer('far', 0.2, 0.1, 80);
    {
        const b = new Mesher({ lit: false });
        const tone = {
            light: K.tint(col('#b8955a'), 0.12),
            mid: K.tint(col('#6a4f30'), 0.12),
            dark: K.tint(col('#2e2218'), 0.1),
            gold: K.tint(col('#d9b565'), 0.1),
            shade: col('#1c1a16'),
        };
        for (let k = 0; k < 10; k++) {
            const x = (k + 0.5) * 8 - 40;
            column(b, x, -6, 11, 0.5, tone, k, 0);
            if (k < 9) archRib(b, x, x + 8, 11.2, 0.3, tone, 0, 0.8);
        }
        b.grid(1, 1, (_i, _j, u, v, g) => {
            g.x = (u - 0.5) * 80;
            g.y = mix(-12, -2.6, v);
            g.z = 2;
            lerpC(_c, K.tint(col('#2a2218'), 0.2), K.tint(col('#6a5438'), 0.35), v);
            g.c = _c;
        });
        K.periodic(far, b, mats.flat, -30);
    }
    {
        const haze = K.layer('haze-far', 0.2, 0.2, 0);
        K.gradientQuad(
            haze,
            [
                [0.3, col('#d3a766'), 0.0],
                [0.55, col('#e2b676'), 0.2],
                [0.8, col('#d3a766'), 0.0],
            ],
            -27,
            mats.haze,
            true
        );
    }
}

function buildGalerieMid(K: Kit, rng: Rng, stone: GoldTone): void {
    const { mats } = K;
    const mid = K.layer('mid', 0.45, 0.3, 72);
    {
        const S = treeStuff(K, 0.22, 2323);
        S.leafCols = [K.tint(col('#233d26'), 0.2), K.tint(col('#4f7a3a'), 0.2), K.tint(col('#a7c25e'), 0.2)];
        const halos = new Mesher({ lit: false, alpha: true });
        const t = {
            light: K.tint(stone.light, 0.22),
            mid: K.tint(stone.mid, 0.25),
            dark: K.tint(stone.dark, 0.25),
            gold: stone.gold,
            shade: stone.shade,
        };
        for (const x of [-26, 10]) {
            column(S.solid, x, -6, 13, 1.0, t, 3);
            column(S.solid, x + 36, -6, 13, 1.0, t, 4);
            archRib(S.solid, x, x + 36, 13.4, 0.55, t, 0, 0.5);
        }
        const lamps: [number, number, number][] = [
            [-8, 13, 4],
            [28, 13, 5.5],
            [-44, 13, 3.2],
        ];
        for (const [x, y, l] of lamps) {
            lamp(S.solid, x, y, l, col('#ffd27a'));
            halo(halos, x, y - l - 0.6, 6, col('#ffc86a'), 0.5);
        }
        const drapes: [number, number][] = [
            [-3, 4.4],
            [-8, 4],
            [24, 4.6],
        ];
        for (const [x, w] of drapes) drape(S.solid, x, 12.4, w, 11 + rng() * 3, col('#43101c'), col('#8e2e3a'), x);
        for (let k = 0; k < 6; k++) vine(S, (k + 0.3) * 12 - 36 + rng() * 4, 13.2, 3 + rng() * 3, 0.3, { leaf: 0.5 });
        K.periodic(mid, S.solid, mats.solid, -22);
        K.periodic(mid, S.leaf, mats.leaf, -22);
        K.periodic(mid, halos, mats.rays, -21.5, 2);
    }
    {
        const haze = K.layer('mist-gold', 0.5, 0.35, 0);
        K.gradientQuad(
            haze,
            [
                [0, col('#241a12'), 0.6],
                [0.25, col('#6a4c28'), 0.22],
                [0.5, col('#c89a58'), 0.06],
                [0.7, col('#ffd48a'), 0.0],
            ],
            -13,
            mats.haze,
            true
        );
    }
}

function buildGalerieNear(K: Kit, rng: Rng, stone: GoldTone): void {
    const { mats } = K;
    const near = K.layer('near', 0.75, 0.5, 96);
    {
        const S = treeStuff(K, 0.04, 4141);
        S.leafCols = [col('#1e381f'), col('#46722f'), col('#a2c258')];
        const halos = new Mesher({ lit: false, alpha: true });
        const t = {
            light: col('#f0d8a2'),
            mid: col('#b08e5e'),
            dark: col('#64492f'),
            gold: stone.gold,
            shade: stone.shade,
        };
        for (const x of [-30, 18]) {
            column(S.solid, x, -9, 22, 1.7, t, 9);
            column(S.solid, x + 48, -9, 22, 1.7, t, 10);
            archRib(S.solid, x, x + 48, 22.3, 0.9, t, 0, 0.55);
        }
        const lamps: [number, number, number][] = [
            [-6, 21, 7],
            [42, 21, 5],
        ];
        for (const [x, y, l] of lamps) {
            lamp(S.solid, x, y, l, col('#ffd27a'));
            halo(halos, x, y - l - 0.6, 8, col('#ffbf5e'), 0.55);
        }
        const drapes: [number, number][] = [
            [-34, 6],
            [14, 6.4],
        ];
        for (const [x, w] of drapes) drape(S.solid, x, 20, w, 17, col('#3a0e1a'), col('#7d2433'), x * 0.3);
        for (let k = 0; k < 9; k++)
            vine(S, (k + 0.4) * 10.7 - 48 + rng() * 3, 21.4, 4 + rng() * 6, 0.6, { r: 0.05, leaf: 0.8 });
        K.periodic(near, S.solid, mats.solid, -8);
        K.periodic(near, S.leaf, mats.leaf, -8);
        K.periodic(near, halos, mats.rays, -7.5, 2);
    }
    K.ticks.push((t, calm) => {
        mats.rays.opacity = calm ? 1 : 0.9 + 0.1 * Math.sin(t * 1.7);
    });
}

function buildGalerieFore(K: Kit, rng: Rng): void {
    const { mats } = K;
    const fg = K.layer('foreground', 1.3, 0, 56);
    const fgBottom = K.anchor(fg, 'bottom');
    const fgTop = K.anchor(fg, 'top');
    {
        const S = treeStuff(K, -0.2, 3131);
        S.leafCols = [col('#050f0b'), col('#0f2a18'), col('#1d4a26')];
        const B = { ...S, solid: new Mesher(), leaf: new Mesher() };
        const T = { ...S, solid: new Mesher(), leaf: new Mesher() };
        for (let k = 0; k < 7; k++)
            fern(B, (k + 0.5) * 8 - 28 + (rng() - 0.5) * 2, -0.2, 0, 1.8 + rng() * 1.2, 8, 0.45);
        for (let k = 0; k < 4; k++) {
            const x = k * 14 - 22 + rng() * 4;
            drape(T.solid, x, 0.6, 3.2, 1.8 + rng() * 1.2, col('#1a060c'), col('#4a1522'), x);
        }
        for (let k = 0; k < 6; k++) {
            const x = ((k + 0.5) * 56) / 6 - 28 + rng() * 3;
            vine(T, x, 0.6, 1.2 + rng() * 1.6, 0, { r: 0.05, leaf: 0.8 });
        }
        K.periodic(fg, B.leaf, mats.leaf, 6.8, 0, fgBottom);
        K.periodic(fg, T.solid, mats.solid, 6.8, 0, fgTop);
        K.periodic(fg, T.leaf, mats.leaf, 6.8, 0, fgTop);
    }
}
