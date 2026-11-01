import type { BuildFn, SfxSynth } from './SfxTypes.ts';
import { PICKUP_LADDER } from './SfxTables.ts';
import { clamp, finite, hz } from './SfxMath.ts';
import type { SfxPrimitives } from './SfxPrimitives.ts';
import { required } from '../../shared/required.ts';

// Timbres: soft sines/triangles for pitched cues, filtered sand hiss for
// contact. Airy, restrained, short tails; everything is in the score's key.
export function createRideBuilds(synth: SfxSynth, p: SfxPrimitives): Record<string, BuildFn> {
    const { context, rand, spread, cents } = synth;
    const { tone, hiss, rockLayers } = p;
    return {
        jump(voice, at, params) {
            const charge = clamp(finite(params.charge, 0), 0, 1);
            hiss(voice, {
                at,
                attack: 0.03 + charge * 0.03,
                decay: 0.16 + charge * 0.14,
                peak: 0.16 + charge * 0.1,
                freq: 380 * (1 + spread(0.1)),
                to: 900 + charge * 1500,
                q: 1.1,
            });
            const freq = hz(synth.root + 7 + (charge > 0.6 ? 5 : 0)) * cents(12);
            tone(voice, {
                freq,
                to: freq * 2 ** ((2 + charge * 3) / 12),
                at,
                attack: 0.012,
                decay: 0.14 + charge * 0.06,
                peak: 0.12,
            });
        },
        landOrdinary(voice, at) {
            hiss(voice, {
                at,
                attack: 0.004,
                decay: 0.11 + rand() * 0.04,
                peak: 0.14,
                type: 'lowpass',
                freq: 900 * (1 + spread(0.15)),
                to: 300,
                q: 0.7,
            });
            tone(voice, { freq: 120 * (1 + spread(0.06)), to: 70, at, attack: 0.004, decay: 0.1, peak: 0.12 });
        },
        landClean(voice, at, params) {
            const turns = clamp(Math.floor(finite(params.turns, 1)), 1, 4);
            hiss(voice, { at, attack: 0.004, decay: 0.12, peak: 0.14, type: 'lowpass', freq: 1100, to: 350, q: 0.7 });
            const strum = 0.05 + rand() * 0.015;
            for (const [index, interval] of [7, 12, 16, 19, 24].slice(0, turns + 1).entries()) {
                const freq = hz(synth.root + interval) * cents(6);
                const when = at + index * strum;
                tone(voice, { freq, at: when, attack: 0.006, decay: 0.5 + rand() * 0.1, peak: 0.12 });
                tone(voice, { freq: freq * 2.01, at: when, attack: 0.004, decay: 0.22, peak: 0.03 });
            }
        },
        landDifficult(voice, at) {
            hiss(voice, {
                at,
                attack: 0.006,
                hold: 0.04,
                decay: 0.26 + rand() * 0.05,
                peak: 0.16,
                type: 'lowpass',
                freq: 700 * (1 + spread(0.12)),
                to: 220,
                q: 0.6,
            });
            hiss(voice, { at, attack: 0.002, decay: 0.08, peak: 0.04, freq: 2400, to: 900, q: 2 });
            tone(voice, {
                type: 'triangle',
                freq: 92 * (1 + spread(0.05)),
                to: 58,
                at,
                attack: 0.005,
                decay: 0.22,
                peak: 0.14,
            });
        },
        wipeout(voice, at, params) {
            // Flow V4: hazards have their own impact. A rock / pillar hits
            // stone (thud + debris) before a shorter tumble; a chasm fall drops
            // away (falling air, far thud). The generic sand tumble is unchanged.
            const cause = params.cause;
            if (cause === 'rock' || cause === 'pillar') {
                rockLayers(voice, at, cause);
                hiss(voice, {
                    at: at + 0.12,
                    attack: 0.02,
                    hold: 0.03,
                    decay: 0.55,
                    peak: 0.12,
                    type: 'lowpass',
                    freq: 1100 * (1 + spread(0.1)),
                    to: 200,
                    q: 0.7,
                    rate: 0.9,
                });
                tone(voice, {
                    freq: hz(synth.root - 5) * cents(8),
                    to: hz(synth.root - 12),
                    glide: 0.6,
                    at: at + 0.1,
                    attack: 0.05,
                    decay: 0.6,
                    peak: 0.05,
                });
                return;
            }
            if (cause === 'chasm') {
                hiss(voice, {
                    at,
                    attack: 0.04,
                    hold: 0.1,
                    decay: 0.6,
                    peak: 0.14,
                    freq: 2400 * (1 + spread(0.1)),
                    to: 260,
                    q: 1.3,
                });
                tone(voice, {
                    freq: hz(synth.root - 5) * cents(8),
                    to: hz(synth.root - 17),
                    glide: 0.8,
                    at,
                    attack: 0.04,
                    decay: 0.85,
                    peak: 0.07,
                });
                const far = at + 0.55 + rand() * 0.05;
                tone(voice, {
                    type: 'triangle',
                    freq: 70 * (1 + spread(0.06)),
                    to: 42,
                    at: far,
                    attack: 0.006,
                    decay: 0.2,
                    peak: 0.1,
                });
                hiss(voice, {
                    at: far,
                    attack: 0.01,
                    decay: 0.45,
                    peak: 0.08,
                    type: 'lowpass',
                    freq: 700,
                    to: 180,
                    q: 0.7,
                    rate: 0.8,
                });
                return;
            }
            hiss(voice, {
                at,
                attack: 0.01,
                hold: 0.05,
                decay: 0.95,
                peak: 0.2,
                type: 'lowpass',
                freq: 1400 * (1 + spread(0.1)),
                to: 200,
                q: 0.7,
                rate: 0.9,
            });
            let bump = at;
            for (let index = 0; index < 3; index++) {
                tone(voice, {
                    type: 'triangle',
                    freq: 100 * (1 + spread(0.08)),
                    to: 60,
                    at: bump,
                    attack: 0.005,
                    decay: 0.12,
                    peak: 0.13 * (1 - index * 0.25),
                });
                bump += 0.16 + rand() * 0.05;
            }
            tone(voice, {
                freq: hz(synth.root - 5) * cents(8),
                to: hz(synth.root - 12),
                glide: 0.7,
                at: at + 0.02,
                attack: 0.05,
                decay: 0.8,
                peak: 0.07,
            });
        },
        pickup(voice, at, params) {
            const step = params.step;
            const freq = hz(synth.root + 12 + required(PICKUP_LADDER[step], 'PICKUP_LADDER[step]')) * cents(5);
            // Higher notes are perceived louder: trim them so the ladder stays even.
            const peak = 0.2 * (1 - step * 0.035);
            tone(voice, { freq, at, attack: 0.006, decay: 0.32 + rand() * 0.08, peak });
            tone(voice, { freq: freq * 3, at, attack: 0.003, decay: 0.12, peak: 0.025 });
            hiss(voice, { at, attack: 0.002, decay: 0.03, peak: 0.03, type: 'highpass', freq: 5000, q: 0.7 });
        },
        comboBank(voice, at, params) {
            const multiplier = clamp(finite(params.multiplier, 2), 1, 16);
            const filter = context.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 900 + Math.min(multiplier, 8) * 250;
            filter.connect(voice.out);
            voice.nodes.push(filter);
            const intervals = [0, 7, 12];
            if (multiplier >= 3) intervals.push(16);
            if (multiplier >= 5) intervals.push(14);
            const strum = 0.025 + rand() * 0.015;
            for (const [index, interval] of intervals.entries()) {
                tone(voice, {
                    type: 'triangle',
                    freq: hz(synth.root + interval) * cents(7),
                    at: at + index * strum,
                    attack: 0.05 + index * 0.02,
                    decay: 1 + rand() * 0.15,
                    peak: 0.08,
                    into: filter,
                });
            }
            hiss(voice, { at: at + 0.04, attack: 0.08, decay: 0.5, peak: 0.03, freq: 3000, q: 1.2 });
        },
        comboLost(voice, at) {
            const first = hz(synth.root + 7) * cents(6);
            const second = hz(synth.root + 2) * cents(6);
            const gap = 0.1 + rand() * 0.03;
            tone(voice, { freq: first, at, attack: 0.01, decay: 0.26, peak: 0.1 });
            tone(voice, { freq: second, to: second * 0.97, at: at + gap, attack: 0.01, decay: 0.34, peak: 0.09 });
            hiss(voice, { at, attack: 0.02, decay: 0.25, peak: 0.07, type: 'lowpass', freq: 600, q: 0.6 });
        },
        skyway(voice, at) {
            hiss(voice, {
                at,
                attack: 0.25,
                hold: 0.05,
                decay: 0.5,
                peak: 0.12,
                freq: 350 * (1 + spread(0.1)),
                to: 2600,
                q: 1.4,
            });
            tone(voice, {
                freq: hz(synth.root + 12) * 2 ** (-4 / 1200),
                at: at + 0.05,
                attack: 0.2,
                decay: 0.7,
                peak: 0.06,
            });
            tone(voice, {
                freq: hz(synth.root + 19) * 2 ** (4 / 1200),
                at: at + 0.08,
                attack: 0.2,
                decay: 0.7,
                peak: 0.06,
            });
        },
        milestone(voice, at) {
            const first = hz(synth.root + 12) * cents(5);
            const second = hz(synth.root + 19) * cents(5);
            const later = at + 0.13 + rand() * 0.03;
            tone(voice, { freq: first, at, attack: 0.006, decay: 0.9, peak: 0.14 });
            tone(voice, { freq: first * 2.76, at, attack: 0.004, decay: 0.3, peak: 0.02 });
            tone(voice, { freq: second, at: later, attack: 0.006, decay: 1, peak: 0.12 });
            tone(voice, { freq: second * 2.76, at: later, attack: 0.004, decay: 0.3, peak: 0.018 });
        },
        act(voice, at) {
            for (const interval of [0, 7, 16]) {
                tone(voice, {
                    freq: hz(synth.root + interval) * cents(6),
                    at: at + rand() * 0.05,
                    attack: 0.45,
                    hold: 0.2,
                    decay: 1.6,
                    peak: 0.06,
                });
            }
            hiss(voice, { at, attack: 0.6, decay: 1.2, peak: 0.08, type: 'lowpass', freq: 500, to: 1200, q: 0.5 });
        },
        uiClick(voice, at) {
            tone(voice, {
                type: 'triangle',
                freq: hz(synth.root + 24) * cents(20),
                at,
                attack: 0.002,
                decay: 0.045,
                peak: 0.12,
            });
        },
        pause(voice, at) {
            tone(voice, {
                freq: hz(synth.root + 19) * cents(6),
                to: hz(synth.root + 12),
                glide: 0.16,
                at,
                attack: 0.01,
                decay: 0.2,
                peak: 0.12,
            });
        },
        resume(voice, at) {
            tone(voice, {
                freq: hz(synth.root + 12) * cents(6),
                to: hz(synth.root + 19),
                glide: 0.14,
                at,
                attack: 0.01,
                decay: 0.2,
                peak: 0.12,
            });
        },
    };
}
