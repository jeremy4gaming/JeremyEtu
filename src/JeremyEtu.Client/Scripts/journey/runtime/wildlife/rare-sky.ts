// Sky and sea rare events: the sand whales, the crane migration, the fogbow, the
// moon veil and the constellation. Drawn into the shared pools, far behind the dunes.
import { required } from '../../../shared/required.ts';
import { jitter, PALETTE, Z } from './constants.ts';
import { shade } from './ink.ts';
import { put, putPart } from './pool.ts';
import { onScreen, skyY } from './view.ts';
import type { Ink, WildlifeFrame, WildlifeSystem } from './types.ts';
import { smoothstep, TURN } from '../../../shared/math.ts';

const WHALE_PARALLAX = 0.08;
// Constellation: star positions (x, y pairs, unit radius) and the lines between them.
const STARS: readonly (readonly [number, number])[] = Object.freeze([
    [-1, 0],
    [-0.71, 0.71],
    [0, 1],
    [0.71, 0.71],
    [1, 0],
    [-0.2, -0.38],
    [0.25, -0.28],
]);
const LINES: readonly (readonly [number, number])[] = Object.freeze([
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [5, 6],
]);
function starAt(index: number) {
    return required(STARS[index], 'STARS[index]');
}

// Les baleines de sable: 2-3 whales breach twice each far behind the dunes,
// sand pouring off their backs and a plume at the crest of each arc.
export function drawLeviathans(wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, env: number) {
    const age = wildlife.eventAge,
        motes = wildlife.motes;
    const count = wildlife.eventVariant > 0.55 ? 3 : 2;
    const shift = -(frame.camX - wildlife.eventCamX) * WHALE_PARALLAX;
    const whale = shade(
        wildlife.inks.whale,
        fog,
        PALETTE.whale,
        PALETTE.birdNight,
        wildlife.conditions.night * 0.6,
        1 - (1 - (0.42 + wildlife.haze)) * env
    );
    for (let w = 0; w < count; w++) {
        const cycle = (age - 1 - w * 2.2) / 7.5;
        if (cycle < 0 || cycle >= 2) continue;
        const breach = Math.floor(cycle),
            phase = cycle - breach;
        const size = 1.25 - w * 0.2;
        const wx = frame.camX + (0.12 + w * 0.3 + breach * 0.12) * frame.halfW + shift + phase * 5;
        const wy = skyY(frame, wx, -0.6 + 0.8 * Math.sin(Math.PI * phase), Z.whales);
        const angle = (0.5 - phase) * 1.2,
            c = Math.cos(angle),
            s = Math.sin(angle);
        const figures = wildlife.figures;
        putPart(figures, whale, wx, wy, Z.whales, c, s, angle, 0, 0, 0, 4.4 * size, 1.05 * size, 1.2 * size);
        putPart(
            figures,
            whale,
            wx,
            wy,
            Z.whales,
            c,
            s,
            angle,
            1.7 * size,
            0.12 * size,
            0,
            1.5 * size,
            0.85 * size,
            1 * size
        );
        putPart(
            figures,
            whale,
            wx,
            wy,
            Z.whales,
            c,
            s,
            angle,
            0.1 * size,
            0.62 * size,
            -0.35,
            0.55 * size,
            0.8 * size,
            0.3 * size
        );
        putPart(
            figures,
            whale,
            wx,
            wy,
            Z.whales,
            c,
            s,
            angle,
            -2.55 * size,
            0.12 * size,
            0.5 * Math.sin(phase * TURN),
            1.2 * size,
            0.32 * size,
            0.9 * size
        );
        const lift = Math.sin(Math.PI * phase);
        for (let d = 0; d < 6; d++) {
            const fall = ((age * 1.3 + d * 0.37) % 1) * 1.6;
            const ox = (-1.6 + d * 0.62) * size,
                oy = 0.5 * size - fall;
            const k = env * 0.16 * lift * (1 - fall / 1.6);
            put(
                motes,
                wx + ox * c - oy * s,
                wy + ox * s + oy * c,
                Z.whales + 0.5,
                0,
                0.7,
                0.9,
                1,
                PALETTE.spray.r * k,
                PALETTE.spray.g * k,
                PALETTE.spray.b * k
            );
        }
        if (phase > 0.35 && phase < 0.8) {
            const rise = (phase - 0.35) / 0.45,
                k = env * 0.14 * (1 - rise);
            const ox = 1.9 * size,
                oy = 0.7 * size + rise * 2.4;
            put(
                motes,
                wx + ox * c - oy * s,
                wy + ox * s + oy * c,
                Z.whales + 0.5,
                0,
                0.8 + rise * 2.2,
                1 + rise * 2.6,
                1,
                PALETTE.spray.r * k,
                PALETTE.spray.g * k,
                PALETTE.spray.b * k
            );
        }
    }
}

// Migration des grues: two "<" formations crossing the far sky, right to left.
export function drawCranes(wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, env: number) {
    const t = wildlife.time,
        age = wildlife.eventAge,
        seconds = wildlife.eventSeconds;
    const crane = shade(
        wildlife.inks.crane,
        fog,
        PALETTE.crane,
        PALETTE.birdNight,
        wildlife.conditions.night * 0.7,
        1 - (1 - (0.35 + wildlife.haze)) * env
    );
    for (let formation = 0; formation < 2; formation++) {
        const size = formation === 0 ? 7 : 5 + Math.round(wildlife.eventVariant * 4);
        const u = 1.3 - ((age - formation * 3) / seconds) * 2.9;
        const lead = frame.camX + u * frame.halfW;
        const baseY = skyY(frame, lead, 0.5 + formation * 0.18, Z.sky);
        for (let j = 0; j < size; j++) {
            const rank = (j + 1) >> 1,
                side = j === 0 ? 0 : j % 2 ? 1 : -1;
            const bx = lead + rank * 0.8;
            const by = baseY + side * rank * 0.3 + Math.sin(t * 0.4 + formation) * 0.2;
            if (!onScreen(frame, bx, 2)) continue;
            const flap = Math.sin(t * 4.6 - rank * 0.7 + formation);
            put(wildlife.birds, bx, by, Z.sky, 0, 0.66, 0.66 * (0.2 + 0.8 * flap), 0.66, crane.r, crane.g, crane.b);
        }
    }
}

// Arc de brume: a pale white bow of overlapping soft streaks, camera-anchored
// (anti-solar, so it travels with the viewer).
export function drawFogbow(wildlife: WildlifeSystem, frame: WildlifeFrame, env: number) {
    const tone = PALETTE.fogbow;
    const cx = frame.camX + 0.18 * frame.halfW,
        radius = 1.05 * frame.halfH;
    const cy = skyY(frame, cx, -0.62, Z.sky);
    for (let index = 0; index < 22; index++) {
        const theta = Math.PI * (0.12 + (0.76 * index) / 21);
        const k = env * 0.055 * (0.7 + 0.3 * Math.sin(theta));
        put(
            wildlife.motes,
            cx + Math.cos(theta) * radius * 1.25,
            cy + Math.sin(theta) * radius,
            Z.sky,
            theta + Math.PI / 2,
            3.4,
            1.1,
            1,
            tone.r * k,
            tone.g * k,
            tone.b * k
        );
    }
}

// Voile de lune: slow pale curtains of violet and teal light.
export function drawMoonVeil(wildlife: WildlifeSystem, frame: WildlifeFrame, env: number) {
    const t = wildlife.time;
    for (let index = 0; index < 7; index++) {
        const tone = index % 2 ? PALETTE.veilB : PALETTE.veilA;
        const px = frame.camX + (-0.7 + index * 0.26) * frame.halfW + Math.sin(t * 0.13 + index) * 0.9;
        const py = skyY(frame, px, 0.5 + jitter(index + 40, 0) * 0.12, Z.sky);
        const k = env * 0.09 * (0.6 + 0.4 * Math.sin(t * 0.45 + index * 1.7));
        put(
            wildlife.motes,
            px,
            py,
            Z.sky,
            Math.sin(t * 0.21 + index * 0.9) * 0.07,
            1.5 + jitter(index + 40, 1),
            7.5 + jitter(index + 40, 2) * 3,
            1,
            tone.r * k,
            tone.g * k,
            tone.b * k
        );
    }
}

// Constellation du veilleur: an arch and a small rider, one line at a time.
export function drawConstellation(wildlife: WildlifeSystem, frame: WildlifeFrame, env: number) {
    const tone = PALETTE.star,
        t = wildlife.time,
        age = wildlife.eventAge;
    const cx = frame.camX + 0.3 * frame.halfW,
        radius = 0.28 * frame.halfH;
    const cy = skyY(frame, cx, 0.42, Z.sky);
    for (const [index, [starX, starY]] of STARS.entries()) {
        const appear = smoothstep(age, 1 + index * 1.2, 1.6 + index * 1.2);
        if (appear <= 0) continue;
        const k = env * appear * 0.8 * (0.8 + 0.2 * Math.sin(t * 1.9 + index));
        put(
            wildlife.motes,
            cx + starX * radius,
            cy + starY * radius,
            Z.sky,
            0,
            0.32,
            0.32,
            1,
            tone.r * k,
            tone.g * k,
            tone.b * k
        );
    }
    for (const [a, b] of LINES) {
        const begin = 1.9 + Math.max(a, b) * 1.2;
        const progress = smoothstep(age, begin, begin + 0.9);
        if (progress <= 0) continue;
        const [fromX, fromY] = starAt(a),
            [toX, toY] = starAt(b);
        const ax = cx + fromX * radius,
            ay = cy + fromY * radius;
        const dx = (toX - fromX) * radius,
            dy = (toY - fromY) * radius;
        const span = Math.hypot(dx, dy) * progress,
            k = env * 0.3;
        put(
            wildlife.motes,
            ax + (dx * progress) / 2,
            ay + (dy * progress) / 2,
            Z.sky,
            Math.atan2(dy, dx),
            span,
            0.08,
            1,
            tone.r * k,
            tone.g * k,
            tone.b * k
        );
    }
}
