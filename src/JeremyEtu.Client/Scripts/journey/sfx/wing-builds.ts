import type { SfxBuilds, SfxSynth } from './types.ts';
import { PICKUP_LADDER } from './tables.ts';
import { hz } from '../../shared/math.ts';
import { pickupStep } from './math.ts';
import type { SfxPrimitives } from './primitives.ts';
import { required } from '../../shared/required.ts';

// Cadence voicing: low stone tonic, fifth, tenth, then the tonic octave that
// resolves the passing ninth. Stone partials sit half-way between semitones
// (x2.31 = 14.5 st, x4.12 = 24.5 st), so they read as stone and never as a
// wrong note.
const CADENCE = Object.freeze([-12, 7, 16, 12]);
const THERMAL_SHIMMER = Object.freeze([19, 24, 28]);

export function createWingBuilds(synth: SfxSynth, p: SfxPrimitives) {
    const { random, spread, cents } = synth;
    const { tone, hiss, stone, flap } = p;
    return {
        // Board bites the stone: short gritty scrape, body puff, low stone knock.
        grindStart(voice, at) {
            const bite = 2200 * (1 + spread(0.12));
            hiss(voice, { at, attack: 0.003, decay: 0.09, peak: 0.1, freq: bite, to: bite * 0.5, q: 1.3 });
            hiss(voice, {
                at,
                attack: 0.004,
                hold: 0.03,
                decay: 0.16,
                peak: 0.08,
                type: 'lowpass',
                freq: 800,
                to: 300,
                q: 0.7,
            });
            const knock = hz(synth.root - 12) * cents(10);
            tone(voice, { type: 'triangle', freq: knock, to: knock * 0.94, at, attack: 0.003, decay: 0.12, peak: 0.1 });
        },
        // One joint = one stone bell on the pickup ladder, an octave below the
        // pickup chime. The first joint is accented, then a gentle lilt.
        grindJoint(voice, at, { index, noteIndex }) {
            const step = pickupStep(noteIndex);
            const accent = index === 0 ? 1.15 : 1 - (index % 2) * 0.12 + spread(0.05);
            stone(
                voice,
                at,
                hz(synth.root + required(PICKUP_LADDER[step], 'PICKUP_LADDER[step]')) * cents(5),
                0.11 * accent * (1 - step * 0.03),
                0.42 + random() * 0.1
            );
            hiss(voice, { at, attack: 0.001, decay: 0.025, peak: 0.025, freq: 3200 * (1 + spread(0.15)), q: 1.5 });
        },
        // Passing ninth resolving onto a strummed stone chord (tonic, fifth,
        // tenth, octave) with a soft air bloom.
        cadence(voice, at) {
            stone(voice, at, hz(synth.root + 14) * cents(5), 0.07, 0.16);
            const land = at + 0.09 + random() * 0.02;
            const strum = 0.03 + random() * 0.012;
            for (const [index, interval] of CADENCE.entries()) {
                stone(
                    voice,
                    land + index * strum,
                    hz(synth.root + interval) * cents(6),
                    interval < 0 ? 0.07 : 0.06,
                    1.1 + random() * 0.2
                );
            }
            hiss(voice, {
                at: land,
                attack: 0.15,
                decay: 0.8,
                peak: 0.04,
                type: 'lowpass',
                freq: 500,
                to: 1400,
                q: 0.6,
            });
        },
        // Cloth snap: a bright crack, a body thup and a smaller echo flap.
        grab(voice, at, { stretch }) {
            const snap = 2600 * (1 + spread(0.15));
            hiss(voice, { at, attack: 0.001, decay: 0.035, peak: 0.16, freq: snap, to: snap * 0.6, q: 1.8 });
            hiss(voice, { at, attack: 0.002, decay: 0.06, peak: 0.07, type: 'lowpass', freq: 700, to: 250, q: 0.8 });
            flap(voice, at + 0.02 + random() * 0.015, snap * 1.3, 0.06, 0.03);
            // A « tendue » grab (at the apex) holds the cloth taut: a
            // fluttering tail and a little air under it.
            if (stretch) {
                let when = at + 0.08;
                for (let index = 0; index < 3; index++) {
                    flap(voice, when, snap * (0.9 - index * 0.12), 0.035 - index * 0.007, 0.03);
                    when += 0.05 + random() * 0.015;
                }
                hiss(voice, { at: at + 0.05, attack: 0.08, decay: 0.25, peak: 0.035, freq: 1200, to: 2200, q: 1 });
            }
        },
        // Wing unfurls: flaps that speed up and brighten until the sail is
        // taut, air filling it, and a soft fifth.
        glideOpen(voice, at) {
            let when = at;
            for (let index = 0; index < 4; index++) {
                flap(voice, when, 900 + index * 450, 0.06 - index * 0.006);
                when += 0.075 - index * 0.015 + random() * 0.01;
            }
            hiss(voice, { at: at + 0.05, attack: 0.18, decay: 0.45, peak: 0.07, freq: 400, to: 1500, q: 0.9 });
            tone(voice, { freq: hz(synth.root + 7) * cents(6), at: at + 0.12, attack: 0.15, decay: 0.5, peak: 0.035 });
        },
        // Wing folds: two quick descending flaps, air settling, a low soft tonic.
        glideClose(voice, at) {
            flap(voice, at, 1600, 0.06);
            flap(voice, at + 0.05 + random() * 0.015, 1000, 0.045, 0.06);
            hiss(voice, { at, attack: 0.01, decay: 0.3, peak: 0.05, type: 'lowpass', freq: 900, to: 300, q: 0.7 });
            tone(voice, { freq: hz(synth.root) * cents(6), at: at + 0.02, attack: 0.02, decay: 0.22, peak: 0.03 });
        },
        // A thermal ahead: faint rising air plus a slow upward shimmer.
        thermalNear(voice, at) {
            hiss(voice, { at, attack: 0.5, decay: 0.8, peak: 0.05, freq: 700, to: 3200, q: 1.6, rate: 1.1 });
            const step = 0.11 + random() * 0.03;
            for (const [index, interval] of THERMAL_SHIMMER.entries()) {
                tone(voice, {
                    freq: hz(synth.root + interval) * cents(8),
                    at: at + 0.15 + index * step,
                    attack: 0.12,
                    decay: 0.5,
                    peak: 0.018,
                });
            }
        },
    } satisfies Partial<SfxBuilds>;
}
