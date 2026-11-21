// Recettes de la météo pour tools/echo2_audio.ts, toutes synthétisées (originales) : pluie sur les feuilles, sur le
// sol, sur l'eau et sur la roche (lits bouclés), gouttes qui tombent des branches, tonnerre lointain qui roule, pas
// mouillés et éclaboussures dans les flaques. Principe : une averse est une foule de petits chocs (grains de bruit
// filtrés, bulles de Minnaert pour l'eau) dont la densité et la couleur changent selon ce qu'ils frappent.

import {
    between,
    bubble,
    brown,
    decay,
    envelope,
    filter,
    mixIn,
    pink,
    reverb,
    samples,
    shape,
    SR,
    strike,
    trim,
    white,
    type Rand,
    type Sig,
} from './dsp.ts';
import type { Recipe } from './recipes-moves.ts';

const SYNTH = 'Synthèse originale (tools/echo2-audio), domaine public';

/**
 * Crépitement : `density` impacts par seconde, chacun un grain de bruit de `len` s filtré autour d'une fréquence tirée
 * entre `f0` et `f1` (répartition logarithmique), d'amplitude très variable (beaucoup de petites gouttes, peu de
 * grosses). `swell(t)` module la densité dans le temps (l'averse respire).
 */
function patter(
    seconds: number,
    density: number,
    f0: number,
    f1: number,
    q: number,
    len: [number, number],
    r: Rand,
    swell: (t: number) => number = () => 1
): Sig {
    const out = new Float32Array(samples(seconds));
    const noise = white(0.05, r);
    const count = Math.round(density * seconds);
    for (let k = 0; k < count; k += 1) {
        const t = r() * seconds;
        if (r() > swell(t)) continue;
        const l = between(r, len[0], len[1]);
        const n = samples(l);
        const f = f0 * Math.pow(f1 / f0, r());
        // Filtre passe-bande à deux pôles, calculé sur place (aucune allocation par grain).
        const w = (2 * Math.PI * f) / SR;
        const alpha = Math.sin(w) / (2 * q);
        const a0 = 1 + alpha;
        const b0 = alpha / a0;
        const a1 = (-2 * Math.cos(w)) / a0;
        const a2 = (1 - alpha) / a0;
        const amp = Math.pow(r(), 2.2) * 1.4;
        const start = Math.round(t * SR);
        const offset = Math.floor(r() * Math.max(1, noise.length - n - 1));
        let x1 = 0;
        let x2 = 0;
        let y1 = 0;
        let y2 = 0;
        for (let i = 0; i < n && start + i < out.length; i += 1) {
            const x = noise[offset + i]!;
            const y = b0 * x - b0 * x2 - a1 * y1 - a2 * y2;
            x2 = x1;
            x1 = x;
            y2 = y1;
            y1 = y;
            const e = Math.min(1, i / (SR * 0.0004)) * Math.exp((-5 * i) / n);
            out[start + i]! += y * e * amp;
        }
    }
    return out;
}

/** Respiration lente de l'averse (somme de sinus), de `lo` à 1. */
const breathe = (seconds: number, lo: number, phase: number) => (t: number) => {
    const u = (2 * Math.PI * t) / seconds;
    return lo + (1 - lo) * (0.5 + 0.3 * Math.sin(u + phase) + 0.2 * Math.sin(3 * u + phase * 2));
};

/** Un canal de pluie sur les feuilles : gouttes claires et serrées, grosses gouttes mates, souffle fin. */
function leavesChannel(d: number, r: Rand, phase: number): Sig {
    const swell = breathe(d, 0.75, phase);
    const out = patter(d, 2600, 2200, 7500, 2.2, [0.003, 0.012], r, swell);
    mixIn(out, patter(d, 90, 700, 1800, 3, [0.015, 0.035], r, swell), 0, 1.4);
    return mixIn(out, filter(filter(pink(d, r), 'hp', 1800, 0.7), 'lp', 9000, 0.7), 0, 0.35);
}

/** Un canal de pluie sur la terre et l'herbe : chuintement large, impacts sourds, quelques bulles de flaques. */
function groundChannel(d: number, r: Rand, phase: number): Sig {
    const swell = breathe(d, 0.8, phase);
    const out = filter(filter(pink(d, r), 'lp', 6500, 0.7), 'hp', 250, 0.7);
    mixIn(out, patter(d, 1400, 350, 2400, 1.6, [0.004, 0.018], r, swell), 0, 1.6);
    mixIn(out, patter(d, 900, 3000, 9000, 1.2, [0.002, 0.006], r, swell), 0, 0.6);
    for (let i = 0; i < d * 14; i += 1)
        bubble(out, between(r, 0, d), between(r, 700, 2200), between(r, 0.015, 0.04), between(r, 0.02, 0.07), 1.8);
    return out;
}

/** Bruit de tonnerre : un grondement qui roule en plusieurs vagues, de plus en plus faibles et sourdes. */
function thunder(r: Rand, d: number, rolls: number, bright: number): Sig {
    const out = new Float32Array(samples(d));
    const deep = filter(brown(d, r), 'lp', 140, 0.7);
    const body = filter(filter(pink(d, r), 'lp', 650 * bright, 0.7), 'hp', 60, 0.7);
    let t = between(r, 0.05, 0.3);
    for (let k = 0; k < rolls; k += 1) {
        const level = Math.pow(0.78, k) * between(r, 0.7, 1);
        const rise = between(r, 0.08, 0.35);
        const fall = between(r, 0.7, 1.6);
        const e = envelope(d, [
            [0, 0],
            [t, 0],
            [t + rise, level],
            [Math.min(d, t + rise + fall), level * 0.25],
            [Math.min(d, t + rise + fall * 2.2), 0],
            [d, 0],
        ]);
        const env = new Float32Array(e.length);
        for (let i = 0; i < e.length; i += 1) env[i] = e[i]! * e[i]!;
        const wave = mixIn(new Float32Array(out.length), deep, 0, 1.3);
        mixIn(wave, body, 0, 0.8);
        mixIn(out, shape(wave, env), 0, 1);
        t += between(r, 0.35, 1.1);
        if (t > d - 2) break;
    }
    // La queue s'assombrit : le grondement s'éloigne en roulant.
    const dark = filter(out, 'lp', (s) => 900 * bright * Math.exp(-s / (d * 0.5)) + 120, 0.7);
    return trim(reverb(dark, 0.45, 2.2, 1.5));
}

/** Goutte qui tombe : sur une feuille (petit choc et résonance brève) ou dans une flaque (bulle claire). */
function drip(n: number, r: Rand): Sig {
    const d = 0.35;
    const out = new Float32Array(samples(d));
    if (n < 3) {
        mixIn(out, shape(filter(white(0.02, r), 'bp', between(r, 2500, 4200), 2), decay(0.02, 0.004)), 0, 0.8);
        mixIn(
            out,
            strike(0.12, between(r, 500, 900), [
                [1, 1, 0.025],
                [2.3, 0.4, 0.012],
            ]),
            0,
            0.35
        );
    } else {
        mixIn(out, shape(filter(white(0.01, r), 'hp', 3000, 0.7), decay(0.01, 0.002)), 0, 0.5);
        bubble(out, 0.003, between(r, 900, 1700), between(r, 0.05, 0.09), 0.9, between(r, 1.8, 2.6));
    }
    return trim(reverb(out, 0.12, 0.6, 0.25));
}

export const WEATHER: Record<string, Recipe> = {
    rainLeaves: { make: (_n, r) => [leavesChannel(16, r, 0), leavesChannel(16, r, 2.1)], origin: SYNTH },
    rainGround: { make: (_n, r) => [groundChannel(16, r, 0.7), groundChannel(16, r, 3)], origin: SYNTH },
    rainWater: {
        make: (_n, r) => {
            const d = 12;
            // Gouttes sur l'eau : une petite bulle claire par goutte, sur un souffle aigu.
            const out = filter(filter(white(d, r), 'hp', 2800, 0.7), 'lp', 10000, 0.7);
            for (let i = 0; i < out.length; i += 1) out[i]! *= 0.12;
            for (let i = 0; i < d * 520; i += 1) {
                const f = 1400 * Math.pow(6500 / 1400, r());
                bubble(out, between(r, 0, d), f, between(r, 0.008, 0.03), Math.pow(r(), 2) * 0.35, between(r, 1.5, 3));
            }
            return mixIn(out, patter(d, 700, 1500, 5000, 2, [0.002, 0.006], r), 0, 0.5);
        },
        origin: SYNTH,
    },
    rainRock: {
        make: (_n, r) => {
            const d = 10;
            const out = patter(d, 1900, 3200, 9500, 1.4, [0.0015, 0.004], r, breathe(d, 0.8, 1));
            return mixIn(out, filter(white(d, r), 'hp', 4500, 0.7), 0, 0.06);
        },
        origin: SYNTH,
    },
    thunder: {
        make: (n, r) => thunder(r, [8, 9, 7.5, 9.5][n]!, [5, 7, 4, 8][n]!, [1, 0.8, 1.2, 0.7][n]!),
        origin: SYNTH,
    },
    drip: { make: (n, r) => drip(n, r), origin: SYNTH },
    stepWet: {
        make: (_n, r) => {
            const d = 0.32;
            // Semelle qui se décolle d'une terre détrempée : souffle mat, succion, deux ou trois bulles.
            const out = shape(filter(white(d, r), 'bp', between(r, 700, 1000), 0.9), decay(d, 0.035, 0.003));
            mixIn(out, shape(filter(white(d, r), 'hp', 2600, 0.7), decay(d, 0.025, 0.002)), 0.012, 0.35);
            const count = 2 + Math.floor(r() * 3);
            for (let i = 0; i < count; i += 1)
                bubble(out, between(r, 0.005, 0.09), between(r, 380, 1100), between(r, 0.02, 0.05), 0.35, 1.6);
            return trim(out);
        },
        origin: SYNTH,
    },
    puddle: {
        make: (_n, r) => {
            const d = 0.55;
            // Le pied dans une flaque : gerbe claire, bulles, puis les gouttelettes qui retombent.
            const out = shape(
                filter(white(d, r), 'bp', (t) => 2400 - t * 2600, 0.7),
                decay(d, 0.06, 0.002)
            );
            mixIn(out, shape(filter(white(d, r), 'lp', 900, 0.7), decay(d, 0.04, 0.002)), 0, 0.6);
            for (let i = 0; i < 9; i += 1)
                bubble(out, between(r, 0.005, 0.14), between(r, 600, 2400), between(r, 0.02, 0.06), 0.3, 2);
            for (let i = 0; i < 7; i += 1)
                bubble(out, between(r, 0.12, 0.4), between(r, 1500, 3500), between(r, 0.01, 0.025), 0.15, 2.5);
            return trim(out);
        },
        origin: SYNTH,
    },
};
