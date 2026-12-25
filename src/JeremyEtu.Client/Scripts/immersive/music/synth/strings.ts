// The two instruments that a wave does not make: a piano, whose strings are struck, and a guitar, whose strings are
// plucked. Each note is made once for a song, then laid down each time it comes back.
import { hz, TURN } from '../../../shared/math.ts';
import { rand } from '../../../shared/random.ts';
import { Filter } from './filter.ts';
import { stereo } from './oscillators.ts';
import type { Stereo } from './oscillators.ts';

export type StringKind = 'piano' | 'guitar';

/** Seconds after which nothing is left of a note. */
const LENGTH = { piano: 2.6, guitar: 2.2 };

// ------------------------------------------------------------------ piano
/** What a string gives above this is not heard. */
const HIGHEST_HERTZ = 9000;
const MOST_PARTIALS = 36;
/** A hammer strikes at an eighth of the string: the partials that do not move there are missing. */
const STRUCK_AT = 1 / 8;
/** Hertz from which a hammer gives less and less: the higher, the brighter the piano. */
const HARDNESS = 3400;
/** Cents: the strings of a note are never quite together, nor the same on both sides. */
const STRINGS = { left: [-0.9, 0.5], right: [-0.4, 1.1] } as const;
/** A partial that is lower than this is not worth its time. */
const SILENCE = 0.0004;

/** A sine that dies away, as a string gives it: two products for each sample. */
function addPartial(side: Float32Array, step: number, fall: number, gain: number) {
    const loss = Math.exp(-1 / fall);
    const [turn, less] = [2 * Math.cos(TURN * step) * loss, loss * loss];
    let before = 0;
    let now = Math.sin(TURN * step) * gain;
    const end = Math.min(side.length, fall * Math.log(gain / SILENCE));
    for (let index = 0; index < end; index += 1) {
        side[index] = (side[index] ?? 0) + now;
        const next = turn * now - less * before;
        before = now;
        now = next;
    }
}

function strike(rate: number, midi: number): Stereo {
    const note = stereo(Math.round(LENGTH.piano * rate));
    const pitch = hz(midi);
    /** A stiff string is sharper and sharper towards the top. */
    const stiffness = 0.00035 * 2 ** ((midi - 60) / 14);
    const random = { seed: midi };
    for (const side of ['left', 'right'] as const) {
        for (let partial = 1; partial <= MOST_PARTIALS; partial += 1) {
            const hertz = pitch * partial * Math.sqrt(1 + stiffness * partial * partial);
            if (hertz > HIGHEST_HERTZ) break;
            const gain =
                (0.25 + Math.abs(Math.sin(Math.PI * partial * STRUCK_AT))) *
                partial ** -0.75 *
                Math.exp(-((hertz / HARDNESS) ** 1.3));
            const fall = rate / (0.7 + pitch / 420 + 0.32 * (hertz / 1000) ** 2);
            for (const cents of STRINGS[side]) {
                addPartial(note[side], (hertz * 2 ** (cents / 1200)) / rate, fall, gain * 0.2);
            }
        }
        knock(note[side], rate, random);
    }
    return note;
}

/** The hammer, felt and wood, before the string. */
function knock(side: Float32Array, rate: number, random: { seed: number }) {
    const felt = new Filter(rate);
    felt.tune(1500, 0.2);
    const rise = 0.0012 * rate;
    for (let index = 0; index < 0.05 * rate; index += 1) {
        const noise = felt.low(rand(random) * 2 - 1) * Math.exp(-index / (0.007 * rate));
        side[index] = (side[index] ?? 0) * Math.min(1, index / rise) + noise * 0.22;
    }
}

// ------------------------------------------------------------------ guitar
/** Share of the string between the bridge and the finger. */
const PLUCKED_AT = 0.17;
/** What a turn of the string takes from the highest sounds, and from all of them. */
const DULL = 0.22;
/** Seconds in which a low string and a high one fall to a thousandth. */
const RINGS = { low: 5, high: 2 };
/** The box: hertz and gain of what it answers to. */
const BOX = [
    [108, 0.9],
    [212, 0.7],
    [410, 0.35],
] as const;

/** A burst of noise that goes round and round in the string, a little duller each time (Karplus and Strong). */
function pluck(rate: number, hertz: number, seed: number) {
    const sound = new Float32Array(Math.round(LENGTH.guitar * rate));
    const turn = rate / hertz - DULL;
    const whole = Math.floor(turn - 0.1);
    const rest = turn - whole;
    // Between two samples: an all-pass filter keeps the string in tune.
    const share = (1 - rest) / (1 + rest);
    const seconds = hertz < 160 ? RINGS.low : hertz > 600 ? RINGS.high : 3.4;
    const loss = 10 ** (-3 / (hertz * seconds));
    const finger = excite(whole, seed);
    let [last, lastIn, lastOut] = [0, 0, 0];
    for (let index = 0; index < sound.length; index += 1) {
        const back = index >= whole ? (sound[index - whole] ?? 0) : 0;
        const tuned = share * back + lastIn - share * lastOut;
        lastIn = back;
        lastOut = tuned;
        sound[index] = (finger[index] ?? 0) + loss * ((1 - DULL) * tuned + DULL * last);
        last = tuned;
    }
    return sound;
}

function excite(length: number, seed: number) {
    const random = { seed };
    const burst = new Float32Array(length);
    let soft = 0;
    for (let index = 0; index < length; index += 1) {
        soft += (rand(random) * 2 - 1 - soft) * 0.55;
        burst[index] = soft;
    }
    const away = Math.max(1, Math.round(length * PLUCKED_AT));
    const middle = burst.reduce((sum, value) => sum + value, 0) / length;
    return burst.map(
        (value, index) => value - middle - 0.9 * (burst[(index + length - away) % length] ?? 0) + 0.9 * middle
    );
}

/** Two guitars that play the same thing, one on each side. */
function strum(rate: number, midi: number): Stereo {
    const note = stereo(Math.round(LENGTH.guitar * rate));
    for (const [index, side] of (['left', 'right'] as const).entries()) {
        const string = pluck(rate, hz(midi) * 2 ** ((index * 6 - 3) / 1200), midi * 2 + index + 1);
        const box = BOX.map(([hertz, gain]) => {
            const filter = new Filter(rate);
            filter.tune(hertz, 0.75);
            return { filter, gain };
        });
        note[side].forEach((_, at) => {
            const heard = string[at] ?? 0;
            note[side][at] = box.reduce((sum, { filter, gain }) => sum + filter.band(heard) * gain, heard * 0.8);
        });
    }
    return note;
}

/** The notes that a song has already asked for. */
export class Strings {
    readonly #rate: number;
    readonly #notes = new Map<string, Stereo>();

    constructor(sampleRate: number) {
        this.#rate = sampleRate;
    }

    note(kind: StringKind, midi: number): Stereo {
        const name = `${kind} ${midi}`;
        const known = this.#notes.get(name);
        if (known) return known;
        const note = kind === 'piano' ? strike(this.#rate, midi) : strum(this.#rate, midi);
        this.#notes.set(name, note);
        return note;
    }
}
