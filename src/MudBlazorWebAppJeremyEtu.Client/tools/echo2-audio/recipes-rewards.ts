// Recettes des récompenses (éclats, rosée, souvenirs, feuille de vie, défis, arrivée) et de l'interface, toutes
// synthétisées (originales) et dans le ton du jeu (ré majeur pentatonique), pour tools/echo2_audio.ts.

import {
    mixIn,
    reverb,
    rustle,
    samples,
    strike,
    trim,
    white,
    whoosh,
    filter,
    shape,
    envelope,
    scale,
    bubble,
    between,
    type Rand,
    type Sig,
} from './dsp.ts';
import type { Recipe } from './recipes-moves.ts';
import { A4, A5, A6, arpeggio, CS6, D4, D5, D6, D7, E5, E6, FS5, FS6, GLASS, BELL, MALLET, pad } from './tones.ts';

const SYNTH = 'Synthèse originale (tools/echo2-audio), domaine public';

/** Interface : petites frappes de bois et de verre, dans le ton du jeu (une note par geste, montante ou descendante). */
function tap(notes: number[], partials: [number, number, number][], gap: number, r: Rand, air = 0): Sig {
    const d = 0.08 + gap * notes.length + 0.35;
    const out = arpeggio(d, notes, gap, partials, 0.5);
    if (air) mixIn(out, whoosh(0.25, 800, 3000, 1, r, 0.5), 0, air);
    return trim(reverb(out, 0.12, 0.6, 0.3));
}

const TAP: [number, number, number][] = [
    [1, 1, 0.05],
    [3.9, 0.15, 0.012],
];
const ui = (make: Recipe['make']): Recipe => ({ make, origin: SYNTH });

export const REWARDS: Record<string, Recipe> = {
    shard: {
        make: (n) => {
            const f = D5 * Math.pow(2, ((n - 1) * 6) / 1200);
            const out = strike(
                1,
                f,
                GLASS.map(([a, b, c]) => [a, b * (n === 2 ? 1.2 : 1), c])
            );
            return trim(reverb(out, 0.2, 0.8, 0.8));
        },
        origin: SYNTH,
    },
    dew: {
        make: (n) => {
            const out = new Float32Array(samples(0.8));
            bubble(out, 0, D5 * (n ? 1.003 : 1), 0.09, 1, 0.9);
            mixIn(out, strike(0.6, D6, GLASS), 0.005, 0.25);
            return trim(reverb(out, 0.25, 0.9, 0.8));
        },
        origin: SYNTH,
    },
    memory: {
        make: (_n, r) => {
            const d = 3;
            const out = arpeggio(d, [D5, FS5, A5, CS6, E6, A6], 0.075, GLASS, 0.4);
            mixIn(out, pad(d, [D6, A6], 0.6, 0.06), 0);
            for (let i = 0; i < 18; i += 1)
                mixIn(out, strike(0.3, between(r, 3000, 6000), GLASS), between(r, 0.3, 2), 0.04);
            return trim(reverb(out, 0.4, 1.2, 1.5));
        },
        origin: SYNTH,
    },
    leafGain: {
        make: (_n, r) => {
            const out = arpeggio(1.4, [783.99, 987.77, D6], 0.09, MALLET, 0.5);
            mixIn(out, rustle(0.4, 3500, 0.7, 500, r), 0, 0.15);
            return trim(reverb(out, 0.2, 0.9, 0.8));
        },
        origin: SYNTH,
    },
    trialStart: {
        make: (_n, r) => {
            const d = 1.4;
            const out = shape(
                filter(white(d, r), 'bp', (t) => 600 * Math.pow(8, Math.min(1, t / 0.5)), 2),
                envelope(
                    d,
                    [
                        [0, 0],
                        [0.45, 1],
                        [0.7, 0],
                    ],
                    2
                )
            );
            scale(out, 0.4);
            mixIn(out, arpeggio(d - 0.3, [D6, A6, D7], 0.12, GLASS, 0.35), 0.3);
            return trim(reverb(out, 0.25, 1, 0.8));
        },
        origin: SYNTH,
    },
    tick: {
        make: () =>
            trim(
                strike(0.12, 1250, [
                    [1, 1, 0.025],
                    [2.7, 0.4, 0.01],
                    [5.1, 0.1, 0.005],
                ])
            ),
        origin: SYNTH,
    },
    tickUrgent: {
        make: () =>
            trim(
                strike(0.12, 1650, [
                    [1, 1, 0.025],
                    [2.7, 0.5, 0.012],
                    [5.1, 0.15, 0.006],
                ])
            ),
        origin: SYNTH,
    },
    trialWon: {
        make: () => {
            const d = 2.6;
            const out = arpeggio(d, [D5, FS5, A5, D6, FS6, A6, D7], 0.07, MALLET, 0.4);
            mixIn(out, arpeggio(d - 0.55, [D6, FS6, A6], 0, GLASS, 0.25), 0.5);
            mixIn(out, pad(d, [D5, A5], 0.3, 0.05), 0);
            return trim(reverb(out, 0.35, 1.1, 1.2));
        },
        origin: SYNTH,
    },
    trialFail: {
        make: (_n, r) => {
            const out = arpeggio(1.5, [A4, 329.63], 0.25, MALLET, 0.5);
            mixIn(out, whoosh(0.6, 2000, 500, 1, r, 0.3), 0.1, 0.25);
            return trim(reverb(out, 0.25, 1, 0.8));
        },
        origin: SYNTH,
    },
    goal: {
        make: (_n, r) => {
            const d = 5;
            const out = arpeggio(d, [D5, E5, FS5, A5, D6, E6, FS6, A6, D7], 0.09, BELL, 0.25);
            mixIn(out, pad(d, [D4, A4, D5, FS5], 0.9, 0.05), 0);
            mixIn(
                out,
                shape(
                    filter(white(d, r), 'hp', 6000, 0.7),
                    envelope(
                        d,
                        [
                            [0, 0],
                            [1.5, 1],
                            [d, 0],
                        ],
                        2
                    )
                ),
                0,
                0.02
            );
            return trim(reverb(out, 0.4, 1.2, 1.5));
        },
        origin: SYNTH,
    },
    uiMove: ui((n, r) => tap([[D6, E6, FS6][n]!], TAP, 0, r)),
    uiConfirm: ui((n, r) => tap(n ? [A5, D6] : [FS5, A5], GLASS, 0.06, r)),
    uiBack: ui((n, r) => tap(n ? [D6, A5] : [A5, FS5], MALLET, 0.06, r)),
    uiToggle: ui((n, r) =>
        tap(
            [n ? A5 : FS5],
            [
                [1, 1, 0.03],
                [2.7, 0.4, 0.01],
                [5.1, 0.1, 0.005],
            ],
            0,
            r
        )
    ),
    uiOpen: ui((_n, r) => tap([D5, A5, D6], GLASS, 0.05, r, 0.3)),
    uiClose: ui((_n, r) => tap([D6, A5, D5], MALLET, 0.05, r, 0.2)),
};
