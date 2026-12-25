// The drums: each sound is made once for a song, then laid down at each hit.
import { hz, TURN } from '../../../shared/math.ts';
import { rand } from '../../../shared/random.ts';
import { Filter } from './filter.ts';
import { stereo } from './oscillators.ts';
import type { Stereo } from './oscillators.ts';
import { soften } from './voice.ts';

export interface KickShape {
    /** MIDI note on which the kick ends. */
    note: number;
    /** Hertz above that note at the start: the punch. */
    punch: number;
    /** Seconds. */
    length: number;
    drive: number;
}

export type Drum =
    'kick' | 'snare' | 'clap' | 'hat' | 'openHat' | 'shaker' | 'stomp' | 'crash' | 'tom' | 'impact' | 'swell';

export type Kit = Readonly<Record<Drum, Stereo>>;

/** The sound of one side, sample by sample, from its time in seconds. */
type Maker = (seconds: number, noise: number) => number;

const fade = (seconds: number, fall: number) => Math.exp(-seconds / fall);

class Workshop {
    readonly #rate: number;
    readonly #random = { seed: 7 };

    constructor(sampleRate: number) {
        this.#rate = sampleRate;
    }

    filter(frequency: number, resonance = 0.3) {
        const filter = new Filter(this.#rate);
        filter.tune(frequency, resonance);
        return filter;
    }

    /** The two sides are the same, unless the maker is asked for two. */
    make(seconds: number, build: () => Maker, wide = false): Stereo {
        const sound = stereo(Math.ceil(seconds * this.#rate));
        this.#fill(sound.left, build());
        if (wide) this.#fill(sound.right, build());
        else sound.right.set(sound.left);
        return sound;
    }

    #fill(side: Float32Array, maker: Maker) {
        for (let index = 0; index < side.length; index += 1) {
            side[index] = maker(index / this.#rate, rand(this.#random) * 2 - 1);
        }
    }

    /** A sine whose pitch falls from `from` hertz above `to`. */
    fallingSine(to: number, from: number, fall: number, click = 0) {
        let phase = 0;
        return (seconds: number) => {
            phase += (to + from * fade(seconds, fall) + click * fade(seconds, 0.0035)) / this.#rate;
            return Math.sin(TURN * phase);
        };
    }

    /** Six squares that share no harmony: the metal of a cymbal. */
    metal() {
        const steps = [2.05, 3.07, 3.69, 5.4, 6.31, 8.23].map((kilohertz) => (kilohertz * 1000) / this.#rate);
        const phases = steps.map((_, index) => index / 6);
        return () => {
            let sum = 0;
            for (let index = 0; index < steps.length; index += 1) {
                const phase = ((phases[index] ?? 0) + (steps[index] ?? 0)) % 1;
                phases[index] = phase;
                sum += phase < 0.5 ? 1 : -1;
            }
            return sum / steps.length;
        };
    }
}

function makeKick(shop: Workshop, { note, punch, length, drive }: KickShape) {
    return shop.make(length * 5, () => {
        const body = shop.fallingSine(hz(note), punch, 0.03, 900);
        const push = 1 + drive * 5;
        return (seconds) => {
            const level = Math.min(1, fade(seconds - length * 0.35, length)) * Math.min(1, seconds / 0.0008);
            return (soften(body(seconds) * push) / soften(push)) * level;
        };
    });
}

function makeSnare(shop: Workshop) {
    return shop.make(
        0.6,
        () => {
            const drum = shop.fallingSine(178, 160, 0.02, 300);
            const skin = shop.filter(1700);
            const air = shop.filter(9500);
            return (seconds, noise) => {
                const wires = air.low(skin.high(noise)) * (fade(seconds, 0.075) + 0.25 * fade(seconds, 0.17));
                return soften(1.5 * (0.75 * drum(seconds) * fade(seconds, 0.055) + 1.25 * wires));
            };
        },
        true
    );
}

function makeClap(shop: Workshop) {
    const hands = [0, 0.011, 0.022];
    return shop.make(
        0.7,
        () => {
            const palm = shop.filter(1250, 0.55);
            const air = shop.filter(700);
            return (seconds, noise) => {
                const claps = hands.reduce((sum, at) => sum + (seconds < at ? 0 : fade(seconds - at, 0.004)), 0);
                const tail = seconds < 0.03 ? 0 : 0.7 * fade(seconds - 0.03, 0.085);
                return soften(2.6 * (palm.band(noise) + 0.35 * air.high(noise)) * (claps + tail));
            };
        },
        true
    );
}

function makeHat(shop: Workshop, fall: number) {
    return shop.make(
        fall * 6,
        () => {
            const bright = shop.filter(7600, 0.35);
            const metal = shop.metal();
            return (seconds, noise) => bright.high(0.65 * noise + 0.5 * metal()) * fade(seconds, fall);
        },
        true
    );
}

/** Seeds that roll forward, then back: it has no start. */
function makeShaker(shop: Workshop) {
    return shop.make(
        0.16,
        () => {
            const seeds = shop.filter(6400, 0.5);
            const air = shop.filter(4200);
            return (seconds, noise) =>
                (0.8 * seeds.band(noise) + 0.5 * air.high(noise)) * Math.min(1, seconds / 0.018) * fade(seconds, 0.034);
        },
        true
    );
}

/** A few feet on a wooden floor, not quite together. */
function makeStomp(shop: Workshop) {
    const feet = [0, 0.009, 0.021];
    return shop.make(
        0.5,
        () => {
            const floor = shop.fallingSine(74, 70, 0.03, 120);
            const wood = shop.filter(330, 0.6);
            return (seconds, noise) => {
                const steps = feet.reduce((sum, at) => sum + (seconds < at ? 0 : fade(seconds - at, 0.02)), 0);
                return soften(1.5 * floor(seconds) * fade(seconds, 0.09) + 1.7 * wood.band(noise) * steps);
            };
        },
        true
    );
}

function makeCrash(shop: Workshop) {
    return shop.make(
        3.2,
        () => {
            const bright = shop.filter(3400);
            const metal = shop.metal();
            return (seconds, noise) =>
                bright.high(0.8 * noise + 0.35 * metal()) * (0.55 * fade(seconds, 0.07) + 0.45 * fade(seconds, 0.62));
        },
        true
    );
}

function makeTom(shop: Workshop) {
    return shop.make(0.6, () => {
        const body = shop.fallingSine(105, 130, 0.045, 260);
        return (seconds) => soften(1.8 * body(seconds)) * fade(seconds, 0.12);
    });
}

/** What falls with the first beat of a drop. */
function makeImpact(shop: Workshop, note: number) {
    return shop.make(2.6, () => {
        const boom = shop.fallingSine(hz(note), 70, 0.16);
        const dust = shop.filter(420);
        return (seconds, noise) =>
            soften(1.6 * boom(seconds)) * fade(seconds, 0.5) + 1.4 * dust.low(noise) * fade(seconds, 0.24);
    });
}

const backwards = ({ left, right }: Stereo): Stereo => ({ left: left.toReversed(), right: right.toReversed() });

export function makeKit(sampleRate: number, kick: KickShape): Kit {
    const shop = new Workshop(sampleRate);
    const crash = makeCrash(shop);
    const swell = Math.round(sampleRate * 1.1);
    return {
        kick: makeKick(shop, kick),
        snare: makeSnare(shop),
        clap: makeClap(shop),
        hat: makeHat(shop, 0.022),
        openHat: makeHat(shop, 0.1),
        shaker: makeShaker(shop),
        stomp: makeStomp(shop),
        crash,
        tom: makeTom(shop),
        impact: makeImpact(shop, kick.note),
        // A crash played backwards: it sucks the ear towards the next bar.
        swell: backwards({ left: crash.left.subarray(0, swell), right: crash.right.subarray(0, swell) }),
    };
}
