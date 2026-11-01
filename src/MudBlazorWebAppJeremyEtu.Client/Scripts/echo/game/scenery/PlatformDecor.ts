import type { Mesher } from './Mesher.ts';
import type { PlatformParams, Rng, Vec3 } from './Types.ts';
import { clamp, FACE_Z, GROUND_DEPTH, mix, sample, smooth } from './MathUtil.ts';
import { _c, _c2, col, lerpC, ramp, scaleC } from './Color.ts';
import { blade, crystal, flower, hangIvy, hangRoot, mushroom, rock, tuft } from './Props.ts';
import { required } from '../../../shared/required.ts';

export function decorate(b: Mesher, P: PlatformParams, x0: number, x1: number, rng: Rng): void {
    const { w, kind } = P;
    const half = w / 2;
    const lo = Math.max(x0, -half + 0.13);
    const hi = Math.min(x1, half - 0.13);
    const ground = kind === 'ground' || kind === 'wall';
    decorateTop(b, P, lo, hi, rng);
    if (ground) decorateGround(b, P, lo, hi, rng);
    else if (P.thin) decorateThin(b, P, lo, hi, rng);
    else decoratePlank(b, P, rng);
    accents(b, P, lo, hi, rng, ground);
}

// touffes d'herbe / roseaux / givre le long du bord haut, jamais plus de ~0.2 m au-dessus de la surface, puis une frange retombant sur la lèvre
function decorateTop(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng): void {
    const { st, theme, zAt, dripAt, plank } = P;
    if (plank) return;
    for (let x = lo + rng() * 0.3; x < hi; x += 0.4 + rng() * 0.55)
        tuft(b, x, 1.2 + rng() * 0.8, rng, st, theme === 'marees' ? 0.26 : 0.19, 3 + ((rng() * 3) | 0));
    for (let x = lo + 0.1; x < hi; x += 0.34 + rng() * 0.3) {
        const d = dripAt(x);
        const len = Math.min(0.9, d * (0.45 + rng() * 0.7));
        ramp(
            _c,
            [
                [0, required(st.lip[0], 'st.lip[0]')],
                [1, required(st.lip[2], 'st.lip[2]')],
            ],
            0.2 + rng() * 0.5
        );
        lerpC(_c2, required(st.lip[1], 'st.lip[1]'), required(st.lip[2], 'st.lip[2]'), 0.6 + rng() * 0.4);
        blade(b, x, -0.04, zAt(x, -0.1) + 0.04, -len, 0.1 + rng() * 0.07, (rng() - 0.5) * 0.24, _c, _c2, rng());
    }
}

function decorateGround(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng): void {
    const { w, st, theme, zAt, depthAt } = P;
    const half = w / 2;
    const count = Math.floor((hi - lo) * 0.42) + 1;
    for (let k = 0; k < count; k++) {
        const x = mix(lo, hi, rng());
        const y = -(0.95 + Math.pow(rng(), 1.5) * (GROUND_DEPTH - 2.2));
        const s = 0.2 + rng() * 0.5 + (rng() < 0.15 ? 0.45 : 0);
        rock(
            b,
            x,
            y,
            zAt(x, y) - 0.02,
            s,
            s * (0.55 + rng() * 0.3),
            0.32 + rng() * 0.12,
            st,
            rng,
            0.8 * (1 - smooth(0.2, 0.8, -y / GROUND_DEPTH)),
            rng() < 0.35
        );
    }
    if (theme === 'jardins' || theme === 'marees') decorateSurfaceRoots(b, P, lo, hi, half, rng);
    if (theme !== 'galerie')
        for (let k = 0; k < Math.floor((hi - lo) / 1.5); k++) {
            const x = mix(lo, hi, rng());
            const y = -(1.3 + Math.pow(rng(), 1.3) * (GROUND_DEPTH - 3));
            const z = zAt(x, y) + 0.07;
            for (let j = 0; j < 4; j++) {
                lerpC(_c, st.moss, required(st.lip[2], 'st.lip[2]'), rng() * 0.7);
                lerpC(_c2, required(st.lip[1], 'st.lip[1]'), st.moss, rng());
                blade(
                    b,
                    x + (j - 1.5) * 0.09,
                    y,
                    z,
                    -(0.18 + rng() * 0.32),
                    0.09 + rng() * 0.05,
                    (rng() - 0.5) * 0.12,
                    _c,
                    _c2,
                    rng()
                );
            }
        }
    for (let x = lo + 0.3; x < hi - 0.2; x += 0.9 + rng() * 1.3) {
        const D = depthAt(x);
        hangRoot(b, x, -D + 0.12, 0.6 + rng() * 0.7, 0.5 + rng() * 1.6, st, rng, 0.06 + rng() * 0.04);
    }
}

// surface roots meandering down the face
function decorateSurfaceRoots(b: Mesher, P: PlatformParams, lo: number, hi: number, half: number, rng: Rng): void {
    const { st, zAt, dripAt } = P;
    for (let x = lo + 0.8; x < hi - 0.5; x += 1.6 + rng() * 2.4) {
        const len = 1.2 + rng() * 2.8;
        const dir = rng() < 0.5 ? -1 : 1;
        const drift = (0.4 + rng() * 1.1) * dir;
        const y0 = -dripAt(x) * 0.7;
        const phase = rng() * 6;
        const ctrl: Vec3[] = [];
        for (let i = 0; i <= 4; i++) {
            const t = i / 4;
            const px = clamp(x + drift * Math.sin(t * 1.7 + phase) * 0.6 + drift * t * 0.5, -half + 0.2, half - 0.2);
            const py = y0 - t * len;
            ctrl.push([px, py, zAt(px, py) + 0.14]);
        }
        b.tube(sample(ctrl, 14), (t) => 0.075 * (1 - t * 0.8) + 0.014, {
            sides: 5,
            phase: rng(),
            color: (t) => {
                lerpC(_c, st.root, st.rootTip, Math.pow(t, 1.2));
                scaleC(_c, 1.15 - 0.2 * t);
                return _c;
            },
        });
    }
}

function decorateThin(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng): void {
    const { st, zAt, depthAt } = P;
    for (let x = lo + 0.2; x < hi - 0.2; x += 0.6 + rng() * 1.1)
        hangRoot(b, x, -depthAt(x) + 0.1, 0.5 + rng() * 1.2, 0.35 + rng() * 0.9, st, rng, 0.04 + rng() * 0.03);
    for (let k = 0; k < Math.floor((hi - lo) / 1.5) + 1; k++) {
        const x = mix(lo, hi, rng());
        const y = -(0.12 + rng() * 0.35);
        rock(b, x, y, zAt(x, y) - 0.02, 0.14 + rng() * 0.2, 0.1 + rng() * 0.12, 0.2, st, rng, 0.9);
    }
}

// plank: rope lashings, nails, seams
function decoratePlank(b: Mesher, P: PlatformParams, rng: Rng): void {
    const { w, st, zAt, thick } = P;
    const half = w / 2;
    const post = _c.set('#4a3626');
    for (const sx of [-1, 1]) {
        const x = sx * (half - 0.28);
        b.tube(
            [
                [x, 0.02, zAt(x, 0) + 0.06],
                [x, -0.3, zAt(x, -0.3) + 0.08],
                [x, -thick + 0.02, zAt(x, -thick) + 0.05],
            ],
            0.055,
            { sides: 6, color: post }
        );
    }
    for (const sx of [-1, 1]) rock(b, sx * (half - 0.12), -0.3, FACE_Z + 0.04, 0.045, 0.045, 0.04, st, rng, 0);
}

// Theme-specific small details: flowers & mushrooms (jardins), shells & copper (marees), crystals (orage), ivy & studs (galerie).
function accents(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng, ground: boolean): void {
    const { theme } = P;
    if (hi <= lo) return;
    if (theme === 'jardins') accentsJardins(b, P, lo, hi, rng, ground);
    else if (theme === 'marees') accentsMarees(b, P, lo, hi, rng, ground);
    else if (theme === 'orage') accentsOrage(b, P, lo, hi, rng, ground);
    else if (theme === 'galerie') accentsGalerie(b, P, lo, hi, rng, ground);
}

function accentsJardins(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng, ground: boolean): void {
    const { zAt, thin, plank } = P;
    const area = hi - lo;
    const pals: [string, string][] = [
        ['#fff1c4', '#f0a63a'],
        ['#ffd2dc', '#e8587f'],
        ['#ffffff', '#f7c548'],
        ['#d8d0ff', '#f4a8d0'],
    ];
    if (!plank)
        for (let k = 0; k < Math.floor(area / (thin ? 3.2 : 4.4)) + (area > 1 ? 1 : 0); k++) {
            const [p, c] = required(pals[(rng() * pals.length) | 0], 'pals[index]');
            flower(b, mix(lo, hi, rng()), -0.02, 0.9 + rng() * 0.9, 0.2 + rng() * 0.09, col(p), col(c), rng);
        }
    if (!plank)
        for (let k = 0; k < Math.floor(area / 8) + (rng() < 0.5 ? 1 : 0); k++)
            mushroom(
                b,
                mix(lo, hi, rng()),
                -0.02,
                0.7 + rng() * 0.7,
                0.15 + rng() * 0.1,
                col(rng() < 0.6 ? '#e8693f' : '#f2b448'),
                col('#f6e9c9'),
                0.4,
                rng
            );
    if (ground)
        for (let k = 0; k < Math.floor(area / 7); k++) {
            const x = mix(lo, hi, rng());
            const y = -(1.2 + rng() * 3);
            mushroom(
                b,
                x + 0.05,
                y - 0.1,
                zAt(x, y) + 0.1,
                0.22 + rng() * 0.18,
                col(rng() < 0.5 ? '#6fd6c2' : '#a58bff'),
                col('#e9f4de'),
                0.9,
                rng
            );
        }
}

function accentsMarees(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng, ground: boolean): void {
    const { st, zAt, plank } = P;
    const area = hi - lo;
    if (!plank)
        for (let k = 0; k < Math.floor(area / 3.5) + 1; k++) {
            const x = mix(lo, hi, rng());
            rock(
                b,
                x,
                -0.04,
                0.9 + rng() * 1,
                0.1 + rng() * 0.07,
                0.07,
                0.06,
                { ...st, stone: [col('#fff0dc'), col('#f6c9c0')] },
                rng,
                0
            );
        }
    if (!ground) return;
    for (let k = 0; k < Math.floor(area / 3.2); k++) {
        const x = mix(lo, hi, rng());
        const y = -(0.9 + rng() * 3.4);
        const z = zAt(x, y);
        for (let j = 0; j < 3; j++)
            rock(
                b,
                x + (rng() - 0.5) * 0.4,
                y + (rng() - 0.5) * 0.3,
                z + 0.02,
                0.07 + rng() * 0.05,
                0.06,
                0.05,
                { ...st, stone: [col('#efe6cf'), col('#d7c8a8')] },
                rng,
                0
            );
    }
    for (let x = lo + 1.5; x < hi - 1; x += 3.5 + rng() * 3.5) {
        const y = -(1.2 + rng() * 2.8);
        b.sphere(x, y, zAt(x, y) + 0.04, 0.24, 0.24, 0.05, {
            seg: 8,
            rings: 2,
            color: (ux, uy) => {
                lerpC(_c, col('#d98652'), col('#b9d9b0'), smooth(0.2, 1, Math.hypot(ux, uy)));
                return _c;
            },
            glow: 0.12,
        });
    }
}

function accentsOrage(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng, ground: boolean): void {
    const { zAt, thin, plank } = P;
    const area = hi - lo;
    const cols: [string, string][] = [
        ['#2a4ea8', '#7fe9ff'],
        ['#5a2f9c', '#d6a4ff'],
        ['#2a6ea8', '#a6fff0'],
    ];
    const topCount = plank ? 0 : Math.floor(area / (thin ? 4 : 3.6)) + 1;
    for (let k = 0; k < topCount; k++) {
        const [a, c] = required(cols[(rng() * cols.length) | 0], 'cols[index]');
        const x = mix(lo, hi, rng());
        const z = 0.8 + rng() * 1.1;
        for (let j = 0; j < 3; j++)
            crystal(
                b,
                x + (j - 1) * 0.1,
                -0.03,
                z + j * 0.05,
                (0.12 + rng() * 0.12) * (j === 1 ? 1.35 : 1),
                0.04 + rng() * 0.02,
                (rng() - 0.5) * 0.5,
                col(a),
                col(c),
                1
            );
    }
    if (ground)
        for (let k = 0; k < Math.floor(area / 3); k++) {
            const [a, c] = required(cols[(rng() * cols.length) | 0], 'cols[index]');
            const x = mix(lo, hi, rng());
            const y = -(0.9 + rng() * 3.8);
            const z = zAt(x, y) + 0.04;
            for (let j = 0; j < 3; j++)
                crystal(
                    b,
                    x + (j - 1) * 0.12,
                    y,
                    z + j * 0.04,
                    0.3 + rng() * 0.3,
                    0.06 + rng() * 0.03,
                    (j - 1) * 0.5 + (rng() - 0.5) * 0.3 - Math.PI / 2 + Math.PI / 2,
                    col(a),
                    col(c),
                    1
                );
        }
}

function accentsGalerie(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng, ground: boolean): void {
    const { st, zAt, thin, plank } = P;
    const gold = _c.set('#f2c866');
    if (st.trim && !plank && !thin)
        for (let x = lo + 0.8; x < hi - 0.4; x += 1.5)
            rock(b, x, -st.trim.y, zAt(x, -0.5) + 0.06, 0.07, 0.07, 0.05, { ...st, stone: [gold.clone()] }, rng, 0);
    for (let x = lo + 1.2; x < hi - 0.6; x += 2.8 + rng() * 5)
        hangIvy(b, x, -0.1, zAt(x, -0.2) + 0.12, ground ? 0.8 + rng() * 2.3 : 0.3 + rng() * 0.5, st, rng);
}
