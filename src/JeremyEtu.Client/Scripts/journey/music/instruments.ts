// The synth: what plays a note while its recording loads, and the only voice of the instruments that have none.

type Partials = readonly (readonly [multiple: number, amount: number])[];
interface SynthSettings {
    readonly wave: OscillatorType;
    readonly cutoff: number;
    readonly attack: number;
    readonly release: number;
    readonly partials: Partials;
}

const PLAIN: Partials = [
    [1, 0.75],
    [2, 0.22],
];
const BOWED: Partials = [
    [1, 0.52],
    [2, 0.24],
    [3, 0.11],
];
const BRASS: Partials = [
    [1, 0.48],
    [2, 0.32],
    [3, 0.15],
];
const BREATH: Partials = [
    [1, 0.83],
    [2, 0.1],
    [3, 0.035],
];
const LOW: Partials = [
    [1, 0.8],
    [2, 0.18],
];

export const SYNTH = {
    trumpet: { wave: 'triangle', cutoff: 1800, attack: 0.008, release: 0.23, partials: PLAIN },
    horn: { wave: 'triangle', cutoff: 1450, attack: 0.08, release: 0.23, partials: BRASS },
    flute: { wave: 'sine', cutoff: 2600, attack: 0.045, release: 0.23, partials: BREATH },
    strings: { wave: 'triangle', cutoff: 1800, attack: 0.15, release: 0.42, partials: BOWED },
    cello: { wave: 'triangle', cutoff: 650, attack: 0.15, release: 0.42, partials: BOWED },
    harp: { wave: 'sine', cutoff: 4200, attack: 0.008, release: 0.32, partials: PLAIN },
    bass: { wave: 'triangle', cutoff: 650, attack: 0.008, release: 0.23, partials: LOW },
    pluck: { wave: 'triangle', cutoff: 1800, attack: 0.008, release: 0.23, partials: PLAIN },
} as const satisfies Readonly<Record<string, SynthSettings>>;

/** What plays a note. */
export type Timbre = keyof typeof SYNTH;

/** Filtered noise. */
export const PERCUSSION = {
    timpani: { type: 'lowpass', cutoff: 210, length: 0.21 },
    brush: { type: 'highpass', cutoff: 1800, length: 0.12 },
    shaker: { type: 'highpass', cutoff: 5200, length: 0.045 },
    hat: { type: 'highpass', cutoff: 7200, length: 0.03 },
} as const satisfies Readonly<Record<string, { type: BiquadFilterType; cutoff: number; length: number }>>;

export type Percussion = keyof typeof PERCUSSION;
