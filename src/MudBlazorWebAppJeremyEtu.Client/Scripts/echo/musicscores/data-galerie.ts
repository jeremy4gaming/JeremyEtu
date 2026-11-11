import type { ScoreData } from './types.ts';

// La galerie des voix. G major, a slow 12/8 lullaby at 72 BPM, 24 bars (80 s before the loop):
// intro 4 · A 8 · B 8 · A' 4.
// A music box over a harp and a glass pad, no pulse to follow. The tune rocks "short-long"
// like a cradle; in B a flute answers it. Intensity only adds breath and a soft shaker.
const ROCK_G = 'B4:2 D5:1 G5:6 D5:3';
const ROCK_E = 'E5:2 G5:1 B5:6 G5:3';

export const GALERIE: ScoreData = {
    id: 'galerie',
    title: 'La galerie des voix',
    bpm: 72,
    grid: 12,
    introBars: 0,
    tonic: 55,
    minor: false,
    ambient: 'hall',
    defaultIntensity: 0.25,
    scale: [7, 9, 11, 0, 2, 4, 6],
    arpBase: 59,
    instruments: {
        pad: 'glass',
        bass: 'sub',
        pluck: 'harp',
        motif: 'musicbox',
        lead: 'flute',
        counter: 'flute',
        shine: 'bell',
    },
    mix: { lead: 0.8, counter: 0.7, bass: 0.8 },
    patterns: {
        bass: { calm: 'r-----------', sway: 'r-----5-----', step: 'r-----5--a--' },
        pluck: { cradle: '0..2..3..2..', drift: '0.....2..3..', lull: '0.2..2.3...2' },
        drums: { air: { shaker: '..o..o..o..o' }, breath: { shaker: '..o..o..o..o', rim: '......o.....' } },
    },
    sections: [
        {
            name: 'intro',
            chords: 'Gadd9 Cmaj7 Gadd9 Dsus4',
            bass: 'calm',
            pluck: 'drift',
            drums: null,
            motif: ['r:6 B4:2 D5:1 G5:3', 'r:6 C5:2 E5:1 G5:3', 'r:6 B4:2 D5:1 A5:3', 'G5:6 D5:6'],
        },
        {
            name: 'A',
            chords: 'Gadd9 Em7 Cmaj7 D Gadd9 Em7 Am7 Dsus4',
            bass: ['sway', 'sway', 'sway', 'step'],
            pluck: ['cradle', 'lull'],
            drums: 'air',
            motif: [
                ROCK_G,
                ROCK_E,
                'A5:2 G5:1 E5:6 C5:3',
                'D5:2 E5:1 F#5:6 r:3',
                'B4:2 D5:1 G5:6 B5:3',
                'D6:2 B5:1 G5:6 E5:3',
                'C5:2 E5:1 A5:3 G5:3 E5:3',
                'D5:9 r:3',
            ],
        },
        {
            name: 'B',
            chords: 'Cmaj7 G/B Am7 D Em7 Cmaj7 Am7 Dsus4',
            bass: ['sway', 'sway', 'sway', 'step'],
            pluck: ['lull', 'cradle'],
            drums: 'breath',
            lead: [
                'E5:6 G5:6',
                'D5:6 B4:3 D5:3',
                'C5:6 E5:6',
                'D5:3 F#5:9',
                'G5:6 B5:6',
                'E5:6 G5:3 E5:3',
                'C5:3 E5:3 A5:6',
                'G5:6 A5:6',
            ],
            motif: [
                null,
                'r:9 G5:2 A5:1',
                null,
                'r:6 A5:2 F#5:1 D5:3',
                null,
                'r:9 B5:2 C6:1',
                null,
                'r:6 D5:2 G5:1 A5:3',
            ],
        },
        {
            name: "A'",
            chords: 'Gadd9 Em7 Cmaj7 Gadd9',
            bass: ['sway', 'sway', 'step', 'calm'],
            pluck: ['cradle', 'lull', 'cradle', 'drift'],
            drums: 'air',
            motif: [ROCK_G, ROCK_E, 'A5:2 G5:1 E5:3 D5:3 B4:3', 'G4:9 r:3'],
            counter: ['D5:12', 'B4:12', 'C5:12', 'B4:9 r:3'],
        },
    ],
};
