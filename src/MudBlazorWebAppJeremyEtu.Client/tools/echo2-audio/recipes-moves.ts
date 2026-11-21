// Recettes des sons de Brin (pas, élans, réceptions, eau) pour tools/echo2_audio.ts. Les pas sur l'herbe, la terre,
// la pierre et le bois partent d'enregistrements CC0 de Kenney (« Impact Sounds »), rendus plus légers (Brin est
// petit) ; tout le reste est synthétisé ici (bruits filtrés, bulles, résonances), donc original.

import {
    between,
    bubble,
    decay,
    envelope,
    filter,
    grain,
    mixIn,
    resample,
    reverb,
    rustle,
    samples,
    scale,
    shape,
    sine,
    trim,
    white,
    whoosh,
    type Rand,
    type Sig,
} from './dsp.ts';

export type Kenney = (file: string) => Sig;
export interface Recipe {
    make(n: number, r: Rand, k: Kenney): Sig | Sig[];
    origin: string;
}

const KENNEY = 'Kenney, « Impact Sounds » (CC0, kenney.nl)';
const SYNTH = 'Synthèse originale (tools/echo2-audio), domaine public';

/** Un pas enregistré, un peu plus aigu et adouci (Brin mesure 1,4 case). */
const recorded = (file: string, ratio: number, lowpass: number): Recipe => ({
    make: (n, _r, k) => trim(filter(resample(k(`impact-sounds/Audio/${file}_00${n}.ogg`), ratio), 'lp', lowpass, 0.7)),
    origin: `${KENNEY} : ${file}_000 à 004, aigu ×${ratio}, passe-bas ${lowpass} Hz`,
});

/** Gerbe de bulles : `count` bulles entre `from` et `to` s, fréquences de f0 à f1 (répartition logarithmique). */
function bubbles(dst: Sig, r: Rand, count: number, from: number, to: number, f0: number, f1: number, amp: number) {
    for (let i = 0; i < count; i += 1) {
        const f = f0 * Math.pow(f1 / f0, r());
        bubble(dst, between(r, from, to), f, between(r, 0.02, 0.08), amp * between(r, 0.4, 1), between(r, 1.2, 3));
    }
}

/** Petit pas dans l'eau peu profonde. */
function waterStep(r: Rand, size = 1): Sig {
    const d = 0.4;
    const out = new Float32Array(samples(d));
    mixIn(out, shape(filter(white(d, r), 'bp', 1400, 0.8), decay(d, 0.03 * size)), 0, 0.6);
    mixIn(
        out,
        shape(
            filter(white(d, r), 'bp', (t) => 2600 - t * 4000, 0.7),
            decay(d, 0.08 * size)
        ),
        0.005,
        0.4
    );
    bubbles(out, r, Math.round(7 * size), 0.01, 0.16, 500, 1600, 0.3);
    return trim(out);
}

/** Élan de tissu : un claquement bref (l'étoffe qui se tend). */
function flap(d: number, f: number, rate: number, r: Rand): Sig {
    const x = filter(white(d, r), 'bp', f, 1.4);
    const am = sine(d, rate);
    for (let i = 0; i < am.length; i += 1) am[i] = 0.55 + 0.45 * am[i]!;
    return shape(shape(x, am), decay(d, d / 3, 0.01));
}

/** Choc sourd : sinus qui plonge de `f0 + span` à `f0`, et bruit grave. */
function thud(d: number, f0: number, span: number, tau: number, r: Rand): Sig {
    const out = shape(
        sine(d, (t) => f0 + span * Math.exp(-t / 0.045)),
        decay(d, tau, 0.001)
    );
    return mixIn(out, shape(filter(white(d, r), 'lp', 320, 0.7), decay(d, tau * 0.7, 0.001)), 0, 0.7);
}

/** Frottement granuleux (dérapage, glissade). */
function scrape(d: number, f0: number, f1: number, r: Rand): Sig {
    const body = new Float32Array(samples(d));
    mixIn(
        body,
        filter(white(d, r), 'bp', (t) => f0 + (f1 - f0) * (t / d), 1.6),
        0,
        0.6
    );
    mixIn(body, rustle(d, (f0 + f1) / 2, 0.8, 260, r), 0, 1);
    mixIn(body, filter(white(d, r), 'lp', 500, 0.7), 0, 0.3);
    return trim(
        shape(
            body,
            envelope(
                d,
                [
                    [0, 0],
                    [0.012, 1],
                    [d * 0.6, 0.7],
                    [d, 0],
                ],
                2
            )
        )
    );
}

export const MOVES: Record<string, Recipe> = {
    stepGrass: recorded('footstep_grass', 1.1, 9000),
    stepDirt: recorded('footstep_snow', 0.94, 4500),
    stepStone: recorded('footstep_concrete', 1.12, 10000),
    stepWood: recorded('footstep_wood', 1.1, 9000),
    stepWater: { make: (_n, r) => waterStep(r), origin: SYNTH },
    stepPad: {
        make: (_n, r) => {
            const d = 0.35;
            const out = shape(filter(white(d, r), 'lp', 700, 0.9), decay(d, 0.05, 0.004));
            mixIn(out, shape(rustle(d, 600, 0.6, 400, r), decay(d, 0.06)), 0, 1.2);
            mixIn(out, thud(d, 70, 50, 0.05, r), 0, 0.5);
            bubbles(out, r, 3, 0.01, 0.1, 250, 500, 0.3);
            mixIn(out, waterStep(r, 0.6), 0.02, 0.4);
            return trim(out);
        },
        origin: SYNTH,
    },
    jump: {
        make: (_n, r) => {
            const d = 0.26;
            const out = whoosh(d, between(r, 450, 600), between(r, 1500, 2000), 1.1, r, 0.35);
            return trim(mixIn(out, flap(0.12, 2200, between(r, 24, 32), r), 0, 0.35));
        },
        origin: SYNTH,
    },
    landHeavy: {
        make: (_n, r) => {
            const d = 0.5;
            const out = thud(d, between(r, 42, 50), 55, 0.12, r);
            mixIn(out, shape(filter(white(0.01, r), 'hp', 2000, 0.7), decay(0.01, 0.003)), 0, 0.3);
            for (let i = 0; i < 6; i += 1) grain(out, between(r, 0.01, 0.14), 0.02, between(r, 1000, 3200), 2, 0.12, r);
            return trim(out);
        },
        origin: SYNTH,
    },
    skid: { make: (_n, r) => scrape(0.42, between(r, 2300, 2700), 1100, r), origin: SYNTH },
    pivot: { make: (_n, r) => scrape(0.16, between(r, 1700, 2000), 1300, r), origin: SYNTH },
    crouch: {
        make: (_n, r) =>
            trim(
                shape(
                    rustle(0.26, 2500, 0.9, 500, r),
                    envelope(
                        0.26,
                        [
                            [0, 0],
                            [0.03, 1],
                            [0.26, 0],
                        ],
                        2
                    )
                )
            ),
        origin: SYNTH,
    },
    grab: {
        make: (n, r, k) => {
            const hand = k(`impact-sounds/Audio/impactSoft_medium_00${n}.ogg`);
            return trim(mixIn(scale(hand, 0.9), rustle(0.12, 3000, 0.8, 400, r), 0, 0.25));
        },
        origin: `${KENNEY} : impactSoft_medium_000 à 002, avec un frottement synthétisé`,
    },
    climb: {
        make: (_n, r) => {
            const out = new Float32Array(samples(0.55));
            mixIn(out, rustle(0.3, 2400, 0.9, 500, r), 0, 0.5);
            mixIn(out, scrape(0.12, 1900, 1400, r), 0.1, 0.6);
            mixIn(out, scrape(0.12, 1800, 1300, r), 0.28, 0.5);
            mixIn(out, thud(0.12, 90, 40, 0.03, r), 0.3, 0.4);
            return trim(out);
        },
        origin: SYNTH,
    },
    glideOpen: {
        make: (_n, r) => {
            const d = 0.4;
            const out = flap(d, between(r, 900, 1300), between(r, 18, 26), r);
            return trim(mixIn(out, whoosh(d, 300, 900, 0.8, r, 0.3), 0, 0.6));
        },
        origin: SYNTH,
    },
    swing: {
        make: (_n, r) => {
            const d = 0.28;
            const out = whoosh(d, between(r, 300, 420), between(r, 2300, 2900), 1.4, r, 0.55);
            return trim(mixIn(out, whoosh(0.16, 900, 4500, 1.6, r, 0.6), 0.08, 0.4));
        },
        origin: SYNTH,
    },
    hit: {
        make: (n, _r, k) => trim(k(`impact-sounds/Audio/impactPunch_medium_00${n}.ogg`)),
        origin: `${KENNEY} : impactPunch_medium_000 à 002`,
    },
    poundStart: {
        make: (_n, r) => {
            const d = 0.42;
            const out = whoosh(d, 500, 3000, 1.2, r, 0.8);
            const am = sine(d, (t) => 16 + 30 * t);
            for (let i = 0; i < am.length; i += 1) am[i] = 0.6 + 0.4 * am[i]!;
            return trim(shape(out, am));
        },
        origin: SYNTH,
    },
    poundImpact: {
        make: (_n, r) => {
            const d = 1;
            const out = thud(d, 38, 75, 0.25, r);
            mixIn(out, shape(filter(white(0.05, r), 'hp', 1500, 0.7), decay(0.05, 0.012)), 0, 0.5);
            for (let i = 0; i < 22; i += 1) {
                const t = Math.pow(r(), 1.6) * 0.6;
                grain(out, t, between(r, 0.01, 0.03), between(r, 900, 4500), 2, 0.25 * (1 - t), r);
            }
            return trim(reverb(out, 0.25, 0.9, 0.8));
        },
        origin: SYNTH,
    },
    dive: {
        make: (_n, r) => {
            const out = whoosh(0.45, between(r, 220, 300), between(r, 1100, 1500), 0.9, r, 0.35);
            return trim(mixIn(out, shape(filter(white(0.45, r), 'lp', 200, 0.7), decay(0.45, 0.15, 0.05)), 0, 0.3));
        },
        origin: SYNTH,
    },
    hurt: {
        make: (_n, r) => {
            const out = new Float32Array(samples(0.5));
            for (const t of [0, between(r, 0.04, 0.06), between(r, 0.1, 0.13)])
                grain(out, t, 0.045, between(r, 3800, 5200), 3, 0.6, r);
            mixIn(out, thud(0.3, 70, 60, 0.05, r), 0.01, 0.7);
            mixIn(out, whoosh(0.3, 1800, 500, 1, r, 0.2), 0.02, 0.3);
            return trim(out);
        },
        origin: SYNTH,
    },
    splash: {
        make: (_n, r) => {
            const d = 1.3;
            const out = shape(filter(white(d, r), 'lp', 2500, 0.7), decay(d, 0.03));
            mixIn(
                out,
                shape(
                    filter(white(d, r), 'bp', (t) => 1800 - 900 * Math.min(1, t), 0.6),
                    decay(d, 0.25)
                ),
                0,
                0.7
            );
            bubbles(out, r, 55, 0.005, 0.6, 280, 1800, 0.25);
            bubbles(out, r, 25, 0.25, 1.05, 1500, 3500, 0.08);
            return trim(reverb(out, 0.15, 1, 0.6));
        },
        origin: SYNTH,
    },
    respawn: {
        make: (_n, r) => {
            const d = 1.1;
            const out = new Float32Array(samples(d));
            const rise = envelope(
                d,
                [
                    [0, 0],
                    [0.85, 1],
                    [0.95, 0],
                ],
                1
            );
            for (let i = 0; i < rise.length; i += 1) rise[i] = Math.pow(rise[i]!, 2.5);
            for (const f of [587.33, 880, 1174.66, 1479.98]) mixIn(out, shape(sine(d, f * 1.003), rise), 0, 0.2);
            mixIn(out, shape(filter(white(d, r), 'hp', 4000, 0.7), rise), 0, 0.05);
            mixIn(
                out,
                shape(
                    sine(0.25, (t) => 500 + 800 * t),
                    decay(0.25, 0.05)
                ),
                0.85,
                0.35
            );
            return trim(reverb(out, 0.3, 1, 1));
        },
        origin: SYNTH,
    },
    glideWind: {
        make: (_n, r) => {
            const d = 6;
            const out = filter(white(d, r), 'bp', 700, 0.5);
            mixIn(out, filter(white(d, r), 'hp', 3000, 0.7), 0, 0.15);
            const am = new Float32Array(out.length);
            for (let i = 0; i < am.length; i += 1) {
                const t = i / 48000;
                am[i] = 1 + 0.15 * Math.sin((2 * Math.PI * t) / 6) + 0.1 * Math.sin((4 * Math.PI * t) / 6 + 1);
            }
            return shape(out, am);
        },
        origin: SYNTH,
    },
};
