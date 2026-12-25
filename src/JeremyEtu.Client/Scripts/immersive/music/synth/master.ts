// The last hands on the mix: the kick pushes the rest away, then everything comes out loud and never too loud.
import { Filter } from './filter.ts';
import type { Stereo } from './oscillators.ts';
import { soften } from './voice.ts';
import type { Desk } from './voice.ts';

/** How much the kick takes from each part. */
const DUCKED = { bass: 0.9, synths: 0.68 };
const LOUDNESS = 0.9;
const CEILING = 0.94;
/** Seconds in which the limiter lets go. */
const LETS_GO = 0.12;
/** What the ear does not hear only takes room. */
const LOWEST_HERTZ = 30;

export class Master {
    readonly #floors: readonly [Filter, Filter];
    readonly #recovery: number;
    readonly #letsGo: number;
    /** Samples since the last kick. */
    #sinceKick = Number.POSITIVE_INFINITY;
    #peak = 0;

    /** `recovery`: samples that the mix takes to come back after a kick. */
    constructor(sampleRate: number, recovery: number) {
        this.#floors = [new Filter(sampleRate), new Filter(sampleRate)];
        for (const floor of this.#floors) floor.tune(LOWEST_HERTZ, 0);
        this.#recovery = recovery;
        this.#letsGo = Math.exp(-1 / (LETS_GO * sampleRate));
    }

    /** `kicks`: the samples of this part on which a kick falls, in order. */
    mix({ drums, bass, synths }: Desk, kicks: readonly number[], length: number): Stereo {
        const left = new Float32Array(length);
        const right = new Float32Array(length);
        let next = 0;
        for (let index = 0; index < length; index += 1) {
            if (index === kicks[next]) {
                this.#sinceKick = 0;
                next += 1;
            }
            const room = 1 - Math.min(1, this.#sinceKick / this.#recovery);
            const pushed = room * room;
            const bassLevel = 1 - DUCKED.bass * pushed;
            const synthLevel = 1 - DUCKED.synths * pushed;
            this.#sinceKick += 1;
            const at = (side: 'left' | 'right') =>
                (drums[side][index] ?? 0) +
                (bass[side][index] ?? 0) * bassLevel +
                (synths[side][index] ?? 0) * synthLevel;
            const heardLeft = soften(this.#floors[0].high(at('left')) * LOUDNESS);
            const heardRight = soften(this.#floors[1].high(at('right')) * LOUDNESS);
            const gain = this.#limit(Math.max(Math.abs(heardLeft), Math.abs(heardRight)));
            left[index] = heardLeft * gain;
            right[index] = heardRight * gain;
        }
        return { left, right };
    }

    #limit(loudest: number) {
        this.#peak = loudest > this.#peak ? loudest : loudest + (this.#peak - loudest) * this.#letsGo;
        return this.#peak > CEILING ? CEILING / this.#peak : 1;
    }
}
