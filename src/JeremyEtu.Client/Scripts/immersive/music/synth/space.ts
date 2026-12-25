// What surrounds the sounds: an echo that goes from one side to the other, and a room. Both remember what they heard
// from one part of a song to the next.
import type { Stereo } from './oscillators.ts';

const FEEDBACK = 0.42;
/** Each echo is duller than the one before. */
const ECHO_DULL = 0.42;

export class Echo {
    readonly #left: Float32Array;
    readonly #right: Float32Array;
    #at = 0;
    #dullLeft = 0;
    #dullRight = 0;

    /** `delay` in samples. */
    constructor(delay: number) {
        this.#left = new Float32Array(delay);
        this.#right = new Float32Array(delay);
    }

    process(input: Stereo, output: Stereo, length: number) {
        const { left, right } = output;
        for (let index = 0; index < length; index += 1) {
            this.#dullLeft += ((this.#left[this.#at] ?? 0) - this.#dullLeft) * (1 - ECHO_DULL);
            this.#dullRight += ((this.#right[this.#at] ?? 0) - this.#dullRight) * (1 - ECHO_DULL);
            const heard = ((input.left[index] ?? 0) + (input.right[index] ?? 0)) / 2;
            this.#left[this.#at] = heard + this.#dullRight * FEEDBACK;
            this.#right[this.#at] = this.#dullLeft;
            left[index] = (left[index] ?? 0) + this.#dullLeft;
            right[index] = (right[index] ?? 0) + this.#dullRight;
            this.#at = this.#at + 1 === this.#left.length ? 0 : this.#at + 1;
        }
    }
}

/** Repeats what it hears, ever more softly: many of them make a room. */
class Comb {
    readonly #line: Float32Array;
    readonly #feedback: number;
    #at = 0;
    #dull = 0;

    constructor(delay: number, feedback: number) {
        this.#line = new Float32Array(delay);
        this.#feedback = feedback;
    }

    next(input: number) {
        const output = this.#line[this.#at] ?? 0;
        this.#dull += (output - this.#dull) * 0.68;
        this.#line[this.#at] = input + this.#dull * this.#feedback;
        this.#at = this.#at + 1 === this.#line.length ? 0 : this.#at + 1;
        return output;
    }
}

/** Blurs the repeats, so that they are no longer heard one by one. */
class Diffuser {
    readonly #line: Float32Array;
    #at = 0;

    constructor(delay: number) {
        this.#line = new Float32Array(delay);
    }

    next(input: number) {
        const stored = this.#line[this.#at] ?? 0;
        this.#line[this.#at] = input + stored * 0.5;
        this.#at = this.#at + 1 === this.#line.length ? 0 : this.#at + 1;
        return stored - input;
    }
}

// Samples at 44,100 Hz, without a common divisor.
const COMBS = [1116, 1277, 1422, 1557, 1617];
const DIFFUSERS = [556, 341, 225];
/** The right side is a little longer: the room has a width. */
const SPREAD = 23;

class Wall {
    readonly #combs: readonly Comb[];
    readonly #diffusers: readonly Diffuser[];

    constructor(sampleRate: number, spread: number, feedback: number) {
        const scaled = (delay: number) => Math.round(((delay + spread) * sampleRate) / 44_100);
        this.#combs = COMBS.map((delay) => new Comb(scaled(delay), feedback));
        this.#diffusers = DIFFUSERS.map((delay) => new Diffuser(scaled(delay)));
    }

    next(input: number) {
        let output = 0;
        for (const comb of this.#combs) output += comb.next(input);
        for (const diffuser of this.#diffusers) output = diffuser.next(output);
        return output;
    }
}

export class Room {
    readonly #left: Wall;
    readonly #right: Wall;

    /** `size` from 0, a cupboard, to 1, a cathedral. */
    constructor(sampleRate: number, size: number) {
        const feedback = 0.7 + 0.25 * size;
        this.#left = new Wall(sampleRate, 0, feedback);
        this.#right = new Wall(sampleRate, SPREAD, feedback);
    }

    process(input: Stereo, output: Stereo, length: number) {
        const { left, right } = output;
        for (let index = 0; index < length; index += 1) {
            const heard = ((input.left[index] ?? 0) + (input.right[index] ?? 0)) * 0.09;
            left[index] = (left[index] ?? 0) + this.#left.next(heard);
            right[index] = (right[index] ?? 0) + this.#right.next(heard);
        }
    }
}
