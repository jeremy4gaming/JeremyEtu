// Recettes des sons du monde (champignons, Ronceurs, cosses et coques, buissons, nénuphars, tronc et radeau, jalons)
// et des récompenses (éclats, rosée, souvenirs, défis, arrivée), en ré majeur pentatonique, pour tools/echo2_audio.ts.
// Les chocs de bois partent d'enregistrements CC0 de Kenney ; tout le reste, interface comprise, est synthétisé
// (cloches, verre et bois par partiels, bruits filtrés, bulles).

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
    strike,
    trim,
    white,
    type Rand,
    type Sig,
} from './dsp.ts';
import type { Recipe } from './recipes-moves.ts';

import { A4, arpeggio, BELL, D4, D6, D7, FS5, FS6, A6, GLASS } from './tones.ts';

const SYNTH = 'Synthèse originale (tools/echo2-audio), domaine public';
const IMPACT = 'Kenney, « Impact Sounds » (CC0, kenney.nl)';

/** Craquement : `count` grains entre 0 et `span` s, de plus en plus rares. */
function crackle(dst: Sig, r: Rand, count: number, span: number, f0: number, f1: number, amp: number) {
    for (let i = 0; i < count; i += 1) {
        const t = Math.pow(r(), 1.7) * span;
        grain(dst, t, between(r, 0.004, 0.02), between(r, f0, f1), between(r, 2, 5), amp * (1 - (t / span) * 0.7), r);
    }
}

function woodBreak(file: string, r: Rand, k: (f: string) => Sig, heavy: boolean): Sig {
    const out = new Float32Array(samples(heavy ? 0.9 : 0.6));
    mixIn(out, k(`impact-sounds/Audio/${file}`), 0, 0.8);
    mixIn(out, shape(filter(white(0.01, r), 'hp', 2500, 0.7), decay(0.01, 0.002)), 0, 0.5);
    const f = between(r, 600, 900) * (heavy ? 0.7 : 1);
    mixIn(
        out,
        strike(0.2, f, [
            [1, 1, 0.035],
            [2.3, 0.5, 0.015],
        ]),
        0,
        0.35
    );
    crackle(out, r, heavy ? 24 : 12, heavy ? 0.5 : 0.3, 1200, 5000, 0.3);
    mixIn(out, shape(filter(white(0.4, r), 'lp', 900, 0.7), decay(0.4, 0.1, 0.02)), 0.02, 0.2);
    if (heavy)
        mixIn(
            out,
            shape(
                sine(0.3, (t) => 70 + 60 * Math.exp(-t / 0.04)),
                decay(0.3, 0.08)
            ),
            0,
            0.5
        );
    return trim(reverb(out, heavy ? 0.12 : 0.08, 0.8, 0.5));
}

/** Clapot (eau qui bat contre un objet ou une rive) : bruit grave par vagues de période `period`. */
function lapping(d: number, period: number, r: Rand): Sig {
    const out = filter(white(d, r), 'lp', 480, 0.7);
    const am = new Float32Array(out.length);
    const p2 = period * 0.73;
    for (let i = 0; i < am.length; i += 1) {
        const t = i / 48000;
        const a = Math.pow(0.5 + 0.5 * Math.sin((2 * Math.PI * t) / period), 3);
        const b = Math.pow(0.5 + 0.5 * Math.sin((2 * Math.PI * t) / p2 + 2), 3);
        am[i] = 0.15 + a * 0.6 + b * 0.4;
    }
    shape(out, am);
    for (let t = 0; t < d; t += period * between(r, 0.4, 0.8))
        bubble(out, t + between(r, 0, 0.2), between(r, 180, 480), between(r, 0.04, 0.1), between(r, 0.1, 0.3), 1.4);
    return out;
}

export const WORLD: Record<string, Recipe> = {
    spring: {
        make: (_n, r) => {
            const d = 0.7;
            const f0 = between(r, 85, 110);
            const out = shape(
                sine(
                    d,
                    (t) => f0 * (1 + 1.4 * (1 - Math.exp(-t / 0.06))) * (1 + 0.03 * Math.sin(t * 57) * Math.exp(-t * 6))
                ),
                decay(d, 0.16, 0.003)
            );
            mixIn(
                out,
                shape(
                    sine(d, (t) => f0 * 2.7 * (1 + (1 - Math.exp(-t / 0.05)))),
                    decay(d, 0.06)
                ),
                0,
                0.25
            );
            mixIn(out, shape(filter(white(0.1, r), 'lp', 400, 0.7), decay(0.1, 0.03)), 0, 0.6);
            return trim(reverb(out, 0.1, 0.8, 0.4));
        },
        origin: SYNTH,
    },
    stomp: {
        make: (_n, r) => {
            const d = 0.35;
            const out = shape(filter(white(d, r), 'lp', 900, 0.8), decay(d, 0.05, 0.003));
            mixIn(
                out,
                shape(
                    sine(d, (t) => 60 + 90 * Math.exp(-t / 0.03)),
                    decay(d, 0.06)
                ),
                0,
                0.8
            );
            crackle(out, r, 8, 0.12, 2000, 4500, 0.35);
            bubble(out, 0.01, 220, 0.06, 0.25, 1.5);
            return trim(out);
        },
        origin: SYNTH,
    },
    foeDefeat: {
        make: (_n, r) => {
            const d = 0.8;
            const out = new Float32Array(samples(d));
            crackle(out, r, 32, 0.45, 2000, 6500, 0.4);
            mixIn(
                out,
                shape(
                    filter(white(d, r), 'lp', (t) => 1500 - 1100 * Math.min(1, t / 0.4), 0.7),
                    envelope(
                        d,
                        [
                            [0, 0],
                            [0.03, 1],
                            [0.4, 0],
                        ],
                        2
                    )
                ),
                0,
                0.6
            );
            mixIn(
                out,
                shape(
                    sine(0.2, (t) => 60 + 70 * Math.exp(-t / 0.03)),
                    decay(0.2, 0.05)
                ),
                0,
                0.4
            );
            return trim(reverb(out, 0.1, 0.8, 0.5));
        },
        origin: SYNTH,
    },
    foeStep: {
        make: (_n, r) => {
            const out = new Float32Array(samples(0.12));
            grain(out, 0, 0.006, between(r, 3000, 5500), 4, 1, r);
            grain(out, between(r, 0.02, 0.04), 0.006, between(r, 3000, 5500), 4, 0.7, r);
            if (r() > 0.5) grain(out, between(r, 0.05, 0.07), 0.005, between(r, 3000, 5500), 4, 0.5, r);
            mixIn(out, rustle(0.1, 3500, 0.8, 300, r), 0, 0.3);
            return trim(out);
        },
        origin: SYNTH,
    },
    huskBreak: {
        make: (n, r, k) => woodBreak(`impactWood_light_00${n}.ogg`, r, k, false),
        origin: `${IMPACT} : impactWood_light_000 à 002, avec craquements synthétisés`,
    },
    shellBreak: {
        make: (n, r, k) => woodBreak(`impactWood_heavy_00${n}.ogg`, r, k, true),
        origin: `${IMPACT} : impactWood_heavy_000 à 002, avec craquements synthétisés`,
    },
    goldenBreak: {
        make: () => trim(reverb(arpeggio(1.6, [D6, FS6, A6, D7, FS6 * 2, A6 * 2], 0.045, GLASS, 0.35), 0.35, 1.1, 1)),
        origin: SYNTH,
    },
    bushRustle: {
        make: (_n, r) => {
            const d = 0.75;
            const out = rustle(d, between(r, 3500, 4500), 0.5, 1400, r, (t) => Math.exp(-t * 4));
            mixIn(
                out,
                rustle(d, 1500, 0.6, 600, r, (t) => Math.exp(-t * 5)),
                0,
                0.5
            );
            grain(out, between(r, 0.02, 0.08), 0.01, 2000, 5, 0.3, r);
            return trim(out);
        },
        origin: SYNTH,
    },
    padSink: {
        make: (_n, r) => {
            const d = 1;
            const out = shape(
                filter(white(d, r), 'lp', 300, 0.7),
                envelope(
                    d,
                    [
                        [0, 0],
                        [0.1, 1],
                        [d, 0],
                    ],
                    2
                )
            );
            scale(out, 0.25);
            for (let i = 0; i < 10; i += 1)
                bubble(
                    out,
                    between(r, 0, 0.7),
                    between(r, 140, 420),
                    between(r, 0.05, 0.12),
                    between(r, 0.2, 0.5),
                    1.2
                );
            return trim(out);
        },
        origin: SYNTH,
    },
    logBump: {
        make: (n, r, k) => {
            const out = new Float32Array(samples(1));
            const hit = filter(
                resample(k(`impact-sounds/Audio/impactWood_heavy_00${n + 3}.ogg`), 0.8),
                'lp',
                1500,
                0.7
            );
            mixIn(out, hit, 0, 0.9);
            mixIn(
                out,
                shape(
                    filter(white(0.6, r), 'bp', 600, 0.7),
                    envelope(
                        0.6,
                        [
                            [0, 0],
                            [0.05, 1],
                            [0.6, 0],
                        ],
                        2
                    )
                ),
                0.02,
                0.3
            );
            for (let i = 0; i < 6; i += 1) bubble(out, between(r, 0.02, 0.3), between(r, 250, 700), 0.06, 0.2, 1.5);
            return trim(out);
        },
        origin: `${IMPACT} : impactWood_heavy_003 et 004 (plus grave), avec clapot synthétisé`,
    },
    floatLoop: {
        make: (_n, r) => {
            const d = 6.5;
            const out = lapping(d, 2, r);
            for (const t of [1.2, 4.1]) {
                const c = 0.45;
                const creak = new Float32Array(samples(c));
                let p = 0;
                for (let i = 0; i < creak.length; i += 1) {
                    p += (40 + 30 * Math.sin(i * 0.0007) + (r() - 0.5) * 20) / 48000;
                    creak[i] = (p % 1) * 2 - 1;
                }
                mixIn(
                    out,
                    shape(
                        filter(creak, 'bp', 800, 4),
                        envelope(
                            c,
                            [
                                [0, 0],
                                [0.1, 1],
                                [c, 0],
                            ],
                            2
                        )
                    ),
                    t,
                    0.15
                );
            }
            return out;
        },
        origin: SYNTH,
    },
    checkpoint: {
        make: (_n, r) => {
            const d = 3;
            const out = shape(
                filter(white(d, r), 'lp', (t) => 200 + 2300 * Math.min(1, t / 0.25), 0.7),
                envelope(
                    d,
                    [
                        [0, 0],
                        [0.08, 1],
                        [0.5, 0],
                    ],
                    2
                )
            );
            scale(out, 0.6);
            crackle(out, r, 10, 0.6, 1500, 4000, 0.15);
            mixIn(out, arpeggio(d - 0.1, [D4, A4, FS5], 0.06, BELL, 0.3), 0.1);
            return trim(reverb(out, 0.3, 1.1, 1.2));
        },
        origin: SYNTH,
    },
};
