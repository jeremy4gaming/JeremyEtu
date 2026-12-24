import type { RareEventId } from '../wildlife.ts';
import type { SfxBuilds, SfxSynth, Voice } from './types.ts';
import { hz } from './math.ts';
import type { SfxPrimitives } from './primitives.ts';
import { required } from '../../shared/required.ts';

// rareEvent voicings (semitones above the tonic, major pentatonic / chord tones).
const CARAVAN_BELLS = Object.freeze([12, 16, 19, 14, 24]);
const STAR_LINES = Object.freeze([0, 7, 12, 16, 19]);
const CHOIR = Object.freeze([0, 7, 16, 12]);
const SHIMMER = Object.freeze([24, 28, 31, 36]);

export function createRareBuilds(synth: SfxSynth, p: SfxPrimitives) {
    const { context, random, cents } = synth;
    const { tone, hiss } = p;
    let rareTurn = 0;

    // The quiet events: a quick high sparkle.
    function shimmer(voice: Voice, at: number, turn: number) {
        for (let index = 0; index < SHIMMER.length; index++) {
            const interval = required(SHIMMER[(index + turn) % SHIMMER.length], 'SHIMMER[i]');
            tone(voice, {
                freq: hz(synth.root + interval) * cents(6),
                at: at + index * (0.07 + random() * 0.02),
                attack: 0.02,
                decay: 0.6,
                peak: 0.04 - index * 0.006,
            });
        }
        hiss(voice, { at, attack: 0.25, decay: 0.8, peak: 0.028, type: 'highpass', freq: 5000, q: 0.7 });
    }

    // `turn` changes the voicing: two sightings of the same event never sound the same.
    const RARE: Record<RareEventId, (voice: Voice, at: number, turn: number) => void> = {
        // Sand leviathans: a slow sub swell on the low tonic, the fifth below,
        // a blowhole exhale, then sand pouring off their backs. (the sub
        // was 10 dB above the other rare cues; -7 dB.)
        leviathan(voice, at) {
            tone(voice, { freq: hz(synth.root - 24) * cents(4), at, attack: 1.2, hold: 1.4, decay: 2.4, peak: 0.07 });
            tone(voice, {
                freq: hz(synth.root - 12) * cents(6),
                at: at + 0.3,
                attack: 1.5,
                hold: 0.9,
                decay: 2.2,
                peak: 0.045,
            });
            tone(voice, {
                type: 'triangle',
                freq: hz(synth.root - 5) * cents(6),
                at: at + 0.7,
                attack: 1.1,
                decay: 1.8,
                peak: 0.022,
            });
            const breath = at + 1.6 + random() * 0.3;
            hiss(voice, {
                at: breath,
                attack: 0.35,
                decay: 1.4,
                peak: 0.07,
                type: 'lowpass',
                freq: 520,
                to: 180,
                q: 0.7,
                rate: 0.7,
            });
            hiss(voice, { at: breath + 0.6, attack: 0.8, decay: 1.8, peak: 0.03, freq: 1800, to: 700, q: 0.9 });
        },
        // Cranes crossing far away: a few faint, slightly falling two-note calls.
        // (+6 dB, they were 9 dB under the other rare cues.)
        cranes(voice, at, turn) {
            let when = at;
            for (let index = 0; index < 4; index++) {
                const high = (index + turn) % 3 !== 1;
                const freq = hz(synth.root + (high ? 24 : 19)) * cents(10);
                tone(voice, {
                    type: 'triangle',
                    freq,
                    to: freq * 0.95,
                    at: when,
                    attack: 0.02,
                    decay: 0.15,
                    peak: 0.064,
                });
                tone(voice, {
                    type: 'triangle',
                    freq: freq * 0.8409,
                    to: freq * 0.81,
                    at: when + 0.11 + random() * 0.03,
                    attack: 0.02,
                    decay: 0.2,
                    peak: 0.052,
                });
                when += 0.34 + random() * 0.28;
            }
        },
        // Lantern caravan: small distant bells, softened through a low-pass.
        caravan(voice, at, turn) {
            const far = context.createBiquadFilter();
            far.type = 'lowpass';
            far.frequency.value = 2400;
            far.connect(voice.out);
            voice.nodes.push(far);
            let when = at;
            for (let index = 0; index < 5; index++) {
                const freq =
                    hz(
                        synth.root + required(CARAVAN_BELLS[(index + turn) % CARAVAN_BELLS.length], 'CARAVAN_BELLS[i]')
                    ) * cents(8);
                tone(voice, { freq, at: when, attack: 0.004, decay: 0.8 + random() * 0.3, peak: 0.045, into: far });
                tone(voice, { freq: freq * 2.76, at: when, attack: 0.002, decay: 0.2, peak: 0.008, into: far });
                when += 0.26 + random() * 0.26;
            }
        },
        // Constellation: a harp answers each line as it is drawn, rising.
        constellation(voice, at, turn) {
            const start = turn % 2;
            for (let index = 0; index < 4; index++) {
                const freq = hz(synth.root + 12 + required(STAR_LINES[start + index], 'STAR_LINES[i]')) * cents(5);
                const when = at + index * (0.3 + random() * 0.06);
                tone(voice, { freq, at: when, attack: 0.005, decay: 1.1, peak: 0.05 - index * 0.006 });
                tone(voice, { freq: freq * 2, at: when, attack: 0.003, decay: 0.3, peak: 0.01 });
            }
        },
        // Moon veil: a slow airy swell with a soft third and fifth.
        moonVeil(voice, at) {
            hiss(voice, { at, attack: 1.4, decay: 2.2, peak: 0.045, freq: 600, to: 2400, q: 1.2, rate: 0.8 });
            tone(voice, {
                type: 'triangle',
                freq: hz(synth.root + 16) * cents(6),
                at: at + 0.3,
                attack: 1.2,
                hold: 0.6,
                decay: 2,
                peak: 0.028,
            });
            tone(voice, {
                type: 'triangle',
                freq: hz(synth.root + 19) * cents(6),
                at: at + 0.6,
                attack: 1.2,
                hold: 0.4,
                decay: 2,
                peak: 0.022,
            });
        },
        // Arch choir: wind whistling through the piers, sounding chord tones.
        archChoir(voice, at, turn) {
            hiss(voice, { at, attack: 0.6, decay: 1.8, peak: 0.03, freq: 900, to: 1300, q: 3 });
            for (let index = 0; index < 3; index++) {
                const interval = required(CHOIR[(index + turn) % CHOIR.length], 'CHOIR[i]');
                tone(voice, {
                    type: 'triangle',
                    freq: hz(synth.root + interval) * cents(6),
                    at: at + 0.2 + index * (0.25 + random() * 0.08),
                    attack: 0.6,
                    hold: 0.4,
                    decay: 1.6,
                    peak: 0.032,
                });
            }
        },
        fogbow: shimmer,
        bloom: shimmer,
    };
    return {
        rareEvent(voice, at, { kind }) {
            RARE[kind](voice, at, rareTurn++);
        },
    } satisfies Partial<SfxBuilds>;
}
