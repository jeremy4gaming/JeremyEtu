// An instrument plays a note: its waves, then a filter that opens and closes, then its envelope.
import { hz, TURN } from '../../../shared/math.ts';
import { rand } from '../../../shared/random.ts';
import { Filter } from './filter.ts';
import { addNoise, addPulse, addSaw, addSine, addTriangle, stereo } from './oscillators.ts';
import type { Ring, Stereo, Wave } from './oscillators.ts';
import { Strings } from './strings.ts';
import type { StringKind } from './strings.ts';

interface Layer {
    shape: 'saw' | 'pulse' | 'triangle' | 'sine' | 'noise';
    gain: number;
    /** Semitones above the note, and those that it climbs while it is held. */
    shift?: number;
    climb?: number;
    /** Copies out of tune with each other: one is thin, seven are a wall. */
    voices?: number;
    /** Cents between the lowest copy and the highest. */
    detune?: number;
    /** 0: every copy in the middle; 1: from one side to the other. */
    width?: number;
    /** Of a pulse. */
    duty?: number;
    /** Of a sine; `fall` in seconds. */
    ring?: Ring;
}

/** Times in seconds: a level falls to a third in `decay`, `release` or `sweepFall`. */
export interface Patch {
    /** What sounds: a string, or waves on top of each other. */
    source: StringKind | readonly Layer[];
    attack: number;
    decay: number;
    sustain: number;
    release: number;
    /** Hertz. */
    cutoff: number;
    /** Octaves by which each note opens the filter. */
    sweep: number;
    sweepFall: number;
    resonance: number;
    drive: number;
    gain: number;
    /** Seconds that it takes to slide from the note before, when both touch. 0 = it never does. */
    glide: number;
    /** Shares sent to the echo and to the room. */
    echo: number;
    room: number;
}

interface Note {
    midi: number;
    /** The note that it slides from. */
    from: number;
    /** Sample of the bus. */
    start: number;
    seconds: number;
    velocity: number;
    /** Octaves that the arrangement adds to the filter. */
    brightness: number;
    /** Times per second that the filter closes, for the basses that speak. 0 = never. */
    wobble: number;
}

export interface Desk {
    drums: Stereo;
    bass: Stereo;
    synths: Stereo;
    echo: Stereo;
    room: Stereo;
}

/** Seconds of the longest note, its end included. */
export const LONGEST_NOTE = 9;
/** A filter that moves is tuned once for this many samples. */
const TUNING = 16;
/** Once the key is up, a sound is lost after this many times its release. */
const TAIL = 7;
/** The same chord comes back many times: the last notes of each instrument are laid down again as they are. */
const KEPT_NOTES = 40;
const WOBBLE_OCTAVES = 3.4;

/** Close to a hyperbolic tangent, and much quicker. */
export function soften(value: number) {
    if (value >= 3) return 1;
    if (value <= -3) return -1;
    const square = value * value;
    return (value * (27 + square)) / (27 + 9 * square);
}

export function addTo(target: Stereo, sound: Stereo, start: number, gain: number) {
    for (const side of ['left', 'right'] as const) {
        const to = target[side];
        const from = sound[side];
        const length = Math.min(from.length, to.length - start);
        for (let index = 0; index < length; index += 1) {
            to[start + index] = (to[start + index] ?? 0) + (from[index] ?? 0) * gain;
        }
    }
}

export class Synth {
    readonly #rate: number;
    readonly #random = { seed: 1 };
    readonly #strings: Strings;
    readonly #kept = new Map<Patch, Map<string, Stereo>>();

    constructor(sampleRate: number) {
        this.#rate = sampleRate;
        this.#strings = new Strings(sampleRate);
    }

    play(desk: Desk, bus: 'bass' | 'synths', patch: Patch, note: Note) {
        const sound = this.#soundOf(patch, note);
        const gain = patch.gain * note.velocity;
        addTo(desk[bus], sound, note.start, gain);
        if (patch.echo > 0) addTo(desk.echo, sound, note.start, gain * patch.echo);
        if (patch.room > 0) addTo(desk.room, sound, note.start, gain * patch.room);
    }

    #soundOf(patch: Patch, note: Note) {
        const kept = this.#kept.get(patch) ?? new Map<string, Stereo>();
        this.#kept.set(patch, kept);
        const held = Math.round(note.seconds * this.#rate);
        const name = [note.midi, note.from, held, note.brightness, note.wobble].join(' ');
        const sound = kept.get(name) ?? this.#make(patch, note, held);
        // The one that comes back is the last to be forgotten.
        kept.delete(name);
        kept.set(name, sound);
        for (const oldest of kept.keys()) {
            if (kept.size <= KEPT_NOTES) break;
            kept.delete(oldest);
        }
        return sound;
    }

    #make(patch: Patch, note: Note, held: number) {
        const tail = Math.ceil(patch.release * TAIL * this.#rate);
        const sound = stereo(Math.min(held + tail, LONGEST_NOTE * this.#rate));
        if (typeof patch.source === 'string') addTo(sound, this.#strings.note(patch.source, note.midi), 0, 1);
        else for (const layer of patch.source) this.#addLayer(sound, layer, note, held, patch.glide);
        this.#shape(sound, patch, note, held);
        return sound;
    }

    #addLayer(sound: Stereo, layer: Layer, { midi, from }: Note, held: number, slide: number) {
        const { shift = 0, climb = 0, voices = 1, detune = 0, width = 0 } = layer;
        const gain = layer.gain / Math.sqrt(voices);
        // A slide ends on the note; a climb leaves from it.
        const glide = climb ? held : slide * this.#rate;
        const growth = glide ? 2 ** ((climb || midi - from) / 12 / glide) : 1;
        const start = climb ? midi : from;
        for (let index = 0; index < voices; index += 1) {
            const place = voices === 1 ? 0 : (index / (voices - 1)) * 2 - 1;
            // One copy out of two on each side: the sharp ones are not all on the right.
            const pan = place * width * (index % 2 === 0 ? 1 : -1);
            this.#addWave(sound, layer, {
                step: hz((glide ? start : midi) + shift + (place * detune) / 200) / this.#rate,
                growth,
                glide,
                phase: voices === 1 ? 0 : rand(this.#random),
                left: gain * Math.min(1, 1 - pan),
                right: gain * Math.min(1, 1 + pan),
            });
        }
    }

    #addWave(sound: Stereo, { shape, duty = 0.5, ring }: Layer, wave: Wave) {
        switch (shape) {
            case 'saw':
                return addSaw(sound, wave);
            case 'pulse':
                return addPulse(sound, wave, duty);
            case 'triangle':
                return addTriangle(sound, wave);
            case 'sine':
                return addSine(sound, wave, ring && { ...ring, fall: ring.fall * this.#rate });
            case 'noise':
                return addNoise(sound, wave, this.#random);
        }
    }

    #shape({ left, right }: Stereo, patch: Patch, note: Note, held: number) {
        const filters = [new Filter(this.#rate), new Filter(this.#rate)] as const;
        const rise = 1 / Math.max(1, patch.attack * this.#rate);
        const decay = Math.exp(-1 / (patch.decay * this.#rate));
        const release = Math.exp(-1 / (patch.release * this.#rate));
        const push = 1 + patch.drive * 4;
        const back = 1 / soften(push);
        let level = 0;
        let rising = true;
        for (let index = 0; index < left.length; index += 1) {
            if (index % TUNING === 0) {
                const frequency = this.#cutoff(patch, note, index / this.#rate);
                for (const filter of filters) filter.tune(frequency, patch.resonance);
            }
            if (index >= held) level *= release;
            else if (rising) {
                level += rise;
                rising = level < 1;
            } else level = patch.sustain + (level - patch.sustain) * decay;
            left[index] = soften(filters[0].low(left[index] ?? 0) * push) * back * level;
            right[index] = soften(filters[1].low(right[index] ?? 0) * push) * back * level;
        }
    }

    #cutoff({ cutoff, sweep, sweepFall }: Patch, { brightness, wobble }: Note, seconds: number) {
        const closed = wobble ? (0.5 + 0.5 * Math.cos(TURN * wobble * seconds)) * WOBBLE_OCTAVES : 0;
        return Math.max(30, cutoff * 2 ** (brightness + sweep * Math.exp(-seconds / sweepFall) - closed));
    }
}
