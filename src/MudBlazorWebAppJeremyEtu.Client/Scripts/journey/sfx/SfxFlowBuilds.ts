import type { BuildFn, SfxSynth } from './SfxTypes.ts';
import { SPIN_STEPS, PICKUP_LADDER } from './SfxTables.ts';
import { clamp, finite, hz, pickupStep } from './SfxMath.ts';
import type { SfxPrimitives } from './SfxPrimitives.ts';
import { required } from '../../shared/required.ts';

// Perfect-launch chime pairs, rotated so a pumping rhythm never repeats one figure.
const PERFECT_CHIMES = Object.freeze([
    { first: 24, second: 31 },
    { first: 28, second: 31 },
    { first: 24, second: 28 },
]);
const FLOW_SHIMMER = Object.freeze([12, 19, 24, 28, 31]);

export function createFlowBuilds(synth: SfxSynth, p: SfxPrimitives): Record<string, BuildFn> {
    const { rand, spread, cents } = synth;
    const { tone, hiss, whooshBy, rockLayers } = p;
    let perfectTurn = 0;
    return {
        // Perfect release at the crest: a singing (high-Q) air band sweeping up
        // from the fifth to the upper fifth, then a small two-note chime. The
        // chime figure rotates so a pumping rhythm never repeats one figure.
        perfect(voice, at) {
            const figure = required(PERFECT_CHIMES[perfectTurn++ % PERFECT_CHIMES.length], 'PERFECT_CHIMES[turn]');
            hiss(voice, {
                at,
                attack: 0.08,
                decay: 0.3,
                peak: 0.12,
                freq: hz(synth.root + 7),
                to: hz(synth.root + 19),
                q: 9,
                rate: 1.05,
            });
            hiss(voice, { at, attack: 0.05, decay: 0.22, peak: 0.04, type: 'highpass', freq: 2500, to: 6000, q: 0.7 });
            const chime = at + 0.11 + rand() * 0.02;
            const first = hz(synth.root + figure.first) * cents(5);
            tone(voice, { freq: first, at: chime, attack: 0.004, decay: 0.45, peak: 0.08 });
            tone(voice, { freq: first * 3, at: chime, attack: 0.002, decay: 0.1, peak: 0.012 });
            tone(voice, {
                freq: hz(synth.root + figure.second) * cents(5),
                at: chime + 0.055 + rand() * 0.01,
                attack: 0.004,
                decay: 0.4,
                peak: 0.055,
            });
        },
        // Landing boost down the face: a forward swish that brightens with the gain.
        boost(voice, at, params) {
            const amount = clamp(finite(params.amount, 1) / 6, 0, 1);
            hiss(voice, {
                at,
                attack: 0.02,
                hold: 0.02,
                decay: 0.18 + amount * 0.12,
                peak: 0.1 + amount * 0.06,
                freq: 700 * (1 + spread(0.1)),
                to: 2600 + amount * 2400,
                q: 1.4,
            });
            hiss(voice, { at: at + 0.015, attack: 0.01, decay: 0.1, peak: 0.04, type: 'highpass', freq: 4200, q: 0.7 });
        },
        // One whirr per completed turn, rising one chord tone per turn (single
        // .. quad+). Front: an airy whoosh that swells and blooms upward with a
        // sine note. Back: a hollow, reversed-sounding swell (slow in, cut
        // short) with a triangle an octave lower.
        spin(voice, at, params) {
            const turn = Math.max(1, Math.floor(finite(params.turn, 1)));
            const rank = Math.min(turn, SPIN_STEPS.length) - 1;
            const back = params.back === true || params.direction === 'back';
            const band = (back ? 520 : 760) * 2 ** ((rank * 3) / 12) * (1 + spread(0.06));
            const note = hz(synth.root + required(SPIN_STEPS[rank], 'SPIN_STEPS[rank]')) * cents(5);
            if (back) {
                hiss(voice, { at, attack: 0.2, decay: 0.06, peak: 0.1, freq: band * 0.7, to: band * 1.3, q: 3 });
                tone(voice, { type: 'triangle', freq: note / 2, at: at + 0.1, attack: 0.1, decay: 0.08, peak: 0.07 });
            } else {
                hiss(voice, { at, attack: 0.07, decay: 0.2, peak: 0.1, freq: band, to: band * 1.8, q: 2.2 });
                tone(voice, { freq: note, at: at + 0.03, attack: 0.01, decay: 0.24, peak: 0.05 });
            }
            if (turn >= 4) tone(voice, { freq: note * 2, at: at + 0.08, attack: 0.004, decay: 0.2, peak: 0.02 });
        },
        // « Enchaînement ×N »: a climbing plucked arpeggio after the landing
        // strum. Each chain callout starts one ladder step higher; named chains
        // end on a held chord bloom.
        chain(voice, at, params) {
            const count = Math.max(4, Math.floor(finite(params.count, 4)));
            const special = !!params.special;
            const start = Math.min(count - 4, 4);
            const notes = Math.min(3 + (count - 4), 5);
            const spacing = 0.055 + rand() * 0.01;
            const first = at + 0.15;
            for (let index = 0; index < notes; index++) {
                const freq =
                    hz(synth.root + 12 + required(PICKUP_LADDER[pickupStep(start + index)], 'PICKUP_LADDER[step]')) *
                    cents(5);
                const when = first + index * spacing;
                tone(voice, {
                    type: 'triangle',
                    freq,
                    at: when,
                    attack: 0.003,
                    decay: 0.2 + index * 0.03,
                    peak: 0.07 - index * 0.006,
                });
                tone(voice, { freq: freq * 2, at: when, attack: 0.002, decay: 0.08, peak: 0.012 });
            }
            if (special) {
                const bloom = first + notes * spacing;
                for (const interval of [12, 19, 28]) {
                    tone(voice, {
                        freq: hz(synth.root + interval) * cents(6),
                        at: bloom + rand() * 0.02,
                        attack: 0.05,
                        hold: 0.1,
                        decay: 0.9,
                        peak: 0.04,
                    });
                }
                hiss(voice, { at: bloom, attack: 0.1, decay: 0.6, peak: 0.03, type: 'highpass', freq: 5000, q: 0.7 });
            }
        },
        // « AU RAS ! »: the obstacle whooshes past, then a quick relieved lift
        // (fifth to octave).
        closeCall(voice, at) {
            whooshBy(voice, at, 0.11);
            const lift = at + 0.2 + rand() * 0.02;
            tone(voice, { freq: hz(synth.root + 19) * cents(5), at: lift, attack: 0.004, decay: 0.12, peak: 0.045 });
            tone(voice, {
                freq: hz(synth.root + 24) * cents(5),
                at: lift + 0.06,
                attack: 0.004,
                decay: 0.3,
                peak: 0.05,
            });
        },
        // Chasm cleared: the ravine resonates (low tonic and fifth below, a
        // narrow humming band) and the far wall echoes a bell twice.
        gapClear(voice, at, params) {
            const width = clamp(finite(params.width, 6), 2, 16);
            const deep = (width - 2) / 14;
            const low = hz(synth.root - 12) * cents(4);
            tone(voice, { freq: low, at, attack: 0.03, hold: 0.05, decay: 1 + deep * 0.6, peak: 0.08 });
            tone(voice, {
                freq: hz(synth.root - 5) * cents(4),
                at: at + 0.02,
                attack: 0.04,
                decay: 0.9 + deep * 0.5,
                peak: 0.05,
            });
            hiss(voice, { at, attack: 0.06, decay: 0.9, peak: 0.05, freq: low * 4, q: 14, rate: 0.8 });
            const bell = hz(synth.root + 12) * cents(3);
            for (let index = 0; index < 3; index++) {
                tone(voice, {
                    freq: bell,
                    at: at + 0.05 + index * (0.21 + rand() * 0.02),
                    attack: 0.004,
                    decay: 0.35,
                    peak: 0.06 * 0.55 ** index,
                });
            }
            if (params.close === true) whooshBy(voice, at, 0.08);
        },
        // Voyage stumble on a rock (Libre hits are wipeouts with cause).
        rockHit(voice, at, params) {
            rockLayers(voice, at, params.kind);
        },
        // Flow starts: a sand-air riser into a low whomp and an in-key shimmer
        // (a deeper level adds a higher note). The score adds its own sting on the grid.
        flowStart(voice, at, params) {
            const level = clamp(Math.floor(finite(params.level, 1)), 1, 3);
            hiss(voice, { at, attack: 0.42, decay: 0.2, peak: 0.1, freq: 300, to: 4200, q: 1.3 });
            hiss(voice, {
                at: at + 0.2,
                attack: 0.25,
                decay: 0.3,
                peak: 0.035,
                type: 'highpass',
                freq: 3000,
                to: 8000,
                q: 0.7,
            });
            const hit = at + 0.44;
            tone(voice, {
                freq: hz(synth.root - 12) * cents(4),
                to: hz(synth.root - 24),
                glide: 0.3,
                at: hit,
                attack: 0.006,
                decay: 0.35,
                peak: 0.1,
            });
            for (let index = 0; index < 3 + level - 1; index++) {
                tone(voice, {
                    freq: hz(synth.root + required(FLOW_SHIMMER[index], 'FLOW_SHIMMER[index]')) * cents(6),
                    at: hit + index * 0.04,
                    attack: 0.02,
                    decay: 0.8,
                    peak: 0.035,
                });
            }
        },
        // Flow runs out: the air settles, a soft falling fifth.
        flowEnd(voice, at) {
            hiss(voice, { at, attack: 0.08, decay: 0.6, peak: 0.05, freq: 2600, to: 500, q: 1 });
            tone(voice, { freq: hz(synth.root + 19) * cents(5), at: at + 0.04, attack: 0.03, decay: 0.3, peak: 0.04 });
            tone(voice, { freq: hz(synth.root + 12) * cents(5), at: at + 0.2, attack: 0.03, decay: 0.55, peak: 0.045 });
        },
        // Storm telegraph. 1: a distant roll of sand thunder; 2: closer and
        // brighter, with a gust; 3 (« dernière chance »): a sand blast and a
        // lub-dub (the score keeps the heartbeat going while it lasts).
        stormWarn(voice, at, params) {
            const level = clamp(Math.floor(finite(params.level, 1)), 1, 3);
            const top = level === 1 ? 520 : 700;
            let when = at;
            for (let index = 0; index < 3; index++) {
                hiss(voice, {
                    at: when,
                    attack: 0.18,
                    decay: 0.7,
                    peak: 0.1 - index * 0.02,
                    type: 'lowpass',
                    freq: top * (1 + spread(0.15)),
                    to: 110,
                    q: 0.9,
                    rate: 0.7,
                });
                when += 0.22 + rand() * 0.16;
            }
            if (level >= 2)
                hiss(voice, { at: at + 0.1, attack: 0.25, decay: 0.5, peak: 0.07, freq: 600, to: 1500, q: 1.1 });
            if (level >= 3) {
                hiss(voice, {
                    at,
                    attack: 0.3,
                    decay: 0.6,
                    peak: 0.05,
                    type: 'highpass',
                    freq: 2500,
                    to: 5000,
                    q: 0.7,
                });
                const beat = at + 0.35;
                tone(voice, {
                    freq: hz(synth.root - 24) * cents(4),
                    to: hz(synth.root - 24) * 0.8,
                    at: beat,
                    attack: 0.006,
                    decay: 0.16,
                    peak: 0.07,
                });
                tone(voice, {
                    freq: hz(synth.root - 24) * cents(4),
                    to: hz(synth.root - 24) * 0.8,
                    at: beat + 0.26,
                    attack: 0.006,
                    decay: 0.2,
                    peak: 0.05,
                });
            }
        },
        // The storm engulfs the rider: a roar that swells open then closes over
        // (the lowpass falls as the sand wall passes), a sand blast, a sub
        // impact and the tonic sinking an octave under a falling fifth.
        stormCaught(voice, at) {
            hiss(voice, {
                at,
                attack: 0.35,
                hold: 0.1,
                decay: 1.4,
                peak: 0.11,
                freq: 220,
                to: 2600,
                q: 0.9,
                rate: 0.8,
            });
            hiss(voice, {
                at: at + 0.3,
                attack: 0.1,
                hold: 0.2,
                decay: 1.5,
                peak: 0.09,
                type: 'lowpass',
                freq: 3000,
                to: 150,
                q: 0.7,
                rate: 0.9,
            });
            hiss(voice, { at: at + 0.15, attack: 0.25, decay: 1.2, peak: 0.05, type: 'highpass', freq: 3500, q: 0.7 });
            const hit = at + 0.36;
            tone(voice, {
                type: 'triangle',
                freq: hz(synth.root - 24) * cents(4),
                to: hz(synth.root - 24) * 0.7,
                at: hit,
                attack: 0.008,
                decay: 0.5,
                peak: 0.1,
            });
            tone(voice, {
                freq: hz(synth.root) * cents(5),
                to: hz(synth.root - 12),
                glide: 1.4,
                at: hit,
                attack: 0.08,
                decay: 1.5,
                peak: 0.05,
            });
            tone(voice, {
                freq: hz(synth.root + 7) * cents(5),
                to: hz(synth.root - 5),
                glide: 1.4,
                at: hit + 0.04,
                attack: 0.1,
                decay: 1.4,
                peak: 0.035,
            });
        },
    };
}
