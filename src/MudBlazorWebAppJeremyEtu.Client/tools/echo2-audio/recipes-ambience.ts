// Recettes de l'ambiance du Bois des Sources pour tools/echo2_audio.ts, toutes synthétisées (originales) : vent dans
// les feuilles en rafales (stéréo), insectes (grillons et sauterelles, stéréo), rivière qui babille (bulles), cascade
// (grondement), clapot du lac, Source cristalline (stéréo), huit chants d'oiseaux inventés, tintement des lucioles.
// Les boucles sont rendues un peu plus longues : le script les referme sans couture (dsp.loopify).

import {
    between,
    bubble,
    decay,
    envelope,
    filter,
    mixIn,
    pink,
    rustle,
    samples,
    shape,
    SR,
    strike,
    white,
    type Rand,
    type Sig,
} from './dsp.ts';
import type { Recipe } from './recipes-moves.ts';

const SYNTH = 'Synthèse originale (tools/echo2-audio), domaine public';

/** Modulation lente faite de sinus (périodes en s), autour de `base`. */
function slow(n: number, base: number, waves: [number, number, number][]): Sig {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
        const t = i / SR;
        let v = base;
        for (const [period, depth, phase] of waves) v += depth * Math.sin((2 * Math.PI * t) / period + phase);
        out[i] = Math.max(0, v);
    }
    return out;
}

/** Un canal de vent dans les feuilles : souffle grave, souffle moyen, et feuillage qui bruisse dans les rafales. */
function windChannel(d: number, r: Rand, phase: number): Sig {
    const g = slow(samples(d), 0.62, [
        [d, 0.22, phase],
        [d / 3, 0.12, phase * 2 + 1],
        [d / 7, 0.06, phase + 2],
    ]);
    const out = filter(pink(d, r), 'bp', 450, 0.6);
    mixIn(out, filter(pink(d, r), 'bp', 1200, 0.7), 0, 0.5);
    shape(out, g);
    const leaves = rustle(d, 5000, 0.5, 2600, r, (t) => Math.pow(g[Math.round(t * SR)] ?? 0, 3) * 2);
    return mixIn(out, filter(leaves, 'hp', 2500, 0.7), 0, 0.5);
}

/** Grillon : salves de 3 impulsions à `f` Hz, toutes les `every` s. */
function cricket(dst: Sig, f: number, every: number, amp: number, r: Rand) {
    const d = dst.length / SR;
    for (let t = between(r, 0, every); t < d - 0.2; t += every * between(r, 0.85, 1.15)) {
        const level = amp * between(r, 0.6, 1);
        for (let p = 0; p < 3; p += 1) {
            const n = samples(0.018);
            const o = Math.round((t + p * 0.034) * SR);
            for (let i = 0; i < n && o + i < dst.length; i += 1)
                dst[o + i]! += Math.sin((2 * Math.PI * f * i) / SR) * Math.sin((Math.PI * i) / n) * level;
        }
    }
}

function insectChannel(d: number, r: Rand): Sig {
    const out = new Float32Array(samples(d));
    for (let k = 0; k < 3; k += 1)
        cricket(out, between(r, 4200, 5300), between(r, 0.5, 0.85), between(r, 0.15, 0.4), r);
    // Sauterelle : un bourdonnement haché, par bouffées.
    const buzz = filter(white(d, r), 'bp', 7000, 4);
    const am = new Float32Array(buzz.length);
    let on = 0;
    for (let i = 0; i < am.length; i += 1) {
        if (i % SR === 0) on = r() > 0.55 ? 1 : 0;
        am[i] = on * (Math.sin((2 * Math.PI * 55 * i) / SR) > 0 ? 1 : 0.2);
    }
    return mixIn(out, shape(filter(shape(buzz, am), 'lp', 9000, 0.7), slow(am.length, 1, [[d / 2, 0.3, 0]])), 0, 0.25);
}

/** Chant d'oiseau : syllabes (début, durée, fréquence de départ et d'arrivée), une harmonique discrète. */
function song(syllables: [number, number, number, number][], vibrato = 0): Sig {
    const end = syllables.reduce((m, [t, l]) => Math.max(m, t + l), 0) + 0.05;
    const out = new Float32Array(samples(end));
    for (const [t, l, f0, f1] of syllables) {
        const n = samples(l);
        const o = Math.round(t * SR);
        let p = 0;
        for (let i = 0; i < n && o + i < out.length; i += 1) {
            const u = i / n;
            const f = f0 + (f1 - f0) * u + vibrato * Math.sin(2 * Math.PI * 30 * (i / SR)) * f0;
            p += (2 * Math.PI * f) / SR;
            const e = Math.pow(Math.sin(Math.PI * u), 0.7);
            out[o + i]! += (Math.sin(p) + 0.08 * Math.sin(2 * p)) * e;
        }
    }
    return filter(out, 'lp', 9500, 0.7);
}

const notes = (count: number, gap: number, l: number, f0: number, f1: number, glide = 1.05) =>
    Array.from({ length: count }, (_, i): [number, number, number, number] => {
        const f = f0 + ((f1 - f0) * i) / Math.max(1, count - 1);
        return [i * gap, l, f, f * glide];
    });

const BIRDS: ((r: Rand) => Sig)[] = [
    (r) => song(notes(14, 0.045, 0.026, between(r, 4000, 4400), 3600)), // trille
    (r) => {
        const f = between(r, 3400, 3800);
        return song([
            [0, 0.25, f, f * 0.97],
            [0.33, 0.3, f * 0.82, f * 0.8],
        ]);
    }, // sifflet à deux notes
    (r) => song([[0, 0.9, between(r, 2600, 3000), 3300]], 0.12), // gazouillis
    (r) => song(notes(4, 0.12, 0.045, 2500, 2600, between(r, 1.9, 2.1))), // pépiements montants
    (r) => {
        const out = new Float32Array(samples(1.5));
        for (const [t, f] of [
            [0, 560],
            [0.35, 620],
            [0.8, 520],
        ] as const) {
            const l = 0.3;
            const s = song([[0, l, f * between(r, 0.97, 1.03), f * 0.96]]);
            mixIn(out, filter(s, 'lp', 1400, 0.7), t, 1);
        }
        return out;
    }, // roucoulement grave
    (r) => song(notes(9, 0.055, 0.035, between(r, 5800, 6200), 3200, 0.95)), // cascade descendante
    () =>
        song([
            [0, 0.05, 7000, 6200],
            [0.2, 0.05, 7000, 6200],
        ]), // « tsip »
    (r) => {
        const syllables: [number, number, number, number][] = [];
        let t = 0;
        for (let i = 0; i < 7; i += 1) {
            const f = between(r, 2500, 5200);
            const kind = r();
            syllables.push([t, between(r, 0.04, 0.12), f, kind < 0.33 ? f * 1.4 : kind < 0.66 ? f * 0.7 : f]);
            t += between(r, 0.09, 0.18);
        }
        return song(syllables);
    }, // phrase
];

export const AMBIENCE: Record<string, Recipe> = {
    windLeaves: { make: (_n, r) => [windChannel(25, r, 0), windChannel(25, r, 1.9)], origin: SYNTH },
    insects: { make: (_n, r) => [insectChannel(17, r), insectChannel(17, r)], origin: SYNTH },
    river: {
        make: (_n, r) => {
            const d = 13;
            const out = filter(pink(d, r), 'bp', 500, 0.4);
            mixIn(out, filter(white(d, r), 'bp', 2500, 0.6), 0, 0.05);
            for (let i = 0; i < 900; i += 1) {
                const f = 300 * Math.pow(2200 / 300, r());
                bubble(out, between(r, 0, d), f, between(r, 0.015, 0.06), between(r, 0.04, 0.18), between(r, 1.5, 3));
            }
            return out;
        },
        origin: SYNTH,
    },
    waterfall: {
        make: (_n, r) => {
            const d = 13;
            const out = filter(pink(d, r), 'lp', 2500, 0.7);
            const low = filter(white(d, r), 'lp', 180, 0.7);
            mixIn(out, low, 0, 1.6);
            mixIn(out, filter(white(d, r), 'bp', 4000, 0.5), 0, 0.08);
            for (let i = 0; i < 1500; i += 1)
                bubble(out, between(r, 0, d), between(r, 400, 3000), 0.03, between(r, 0.02, 0.08), 2);
            return shape(
                out,
                slow(out.length, 1, [
                    [d / 3, 0.06, 0],
                    [d / 5, 0.04, 1],
                ])
            );
        },
        origin: SYNTH,
    },
    lake: {
        make: (_n, r) => {
            const d = 13;
            const out = filter(white(d, r), 'lp', 450, 0.7);
            shape(
                out,
                slow(out.length, 0.15, [
                    [2.4, 0.3, 0],
                    [1.75, 0.2, 1],
                ])
            );
            for (let t = 0.3; t < d; t += between(r, 0.6, 1.6)) {
                bubble(out, t, between(r, 200, 500), between(r, 0.04, 0.09), between(r, 0.05, 0.2), 1.3);
                mixIn(out, shape(filter(white(0.08, r), 'bp', 1200, 1), decay(0.08, 0.02)), t + 0.02, 0.05);
            }
            return out;
        },
        origin: SYNTH,
    },
    source: {
        make: (_n, r) => {
            const d = 17;
            const chord = [587.33, 880, 1174.66, 1479.98, 1760, 2349.32];
            const side = (detune: number, phase: number) => {
                const out = new Float32Array(samples(d));
                chord.forEach((f, k) => {
                    const am = slow(out.length, 0.5, [[d / (1 + (k % 3)), 0.5, phase + k]]);
                    const n = out.length;
                    for (let i = 0; i < n; i += 1)
                        out[i]! += Math.sin((2 * Math.PI * (f + detune) * i) / SR) * am[i]! * (0.12 / (1 + k * 0.4));
                });
                for (let i = 0; i < 14; i += 1)
                    mixIn(
                        out,
                        strike(0.6, between(r, 2500, 5000), [
                            [1, 1, 0.15],
                            [2.76, 0.3, 0.05],
                        ]),
                        between(r, 0, d - 1),
                        0.05
                    );
                return mixIn(out, filter(white(d, r), 'hp', 5000, 0.7), 0, 0.01);
            };
            return [side(0, 0), side(0.125, 1.3)];
        },
        origin: SYNTH,
    },
    bird: { make: (n, r) => BIRDS[n]!(r), origin: SYNTH },
    firefly: {
        make: (_n, r) => {
            const out = new Float32Array(samples(0.6));
            const count = 2 + Math.floor(r() * 2);
            for (let i = 0; i < count; i += 1)
                mixIn(
                    out,
                    strike(0.4, between(r, 3000, 6000), [
                        [1, 1, 0.08],
                        [2.76, 0.25, 0.03],
                    ]),
                    between(r, 0, 0.15),
                    0.4
                );
            return shape(
                out,
                envelope(0.6, [
                    [0, 1],
                    [0.5, 1],
                    [0.6, 0],
                ])
            );
        },
        origin: SYNTH,
    },
};
