// Turns a song into sound, one bar at a time and in order: the first bar is ready long before the last one.
import { BANDS } from './bands.ts';
import { writeBar } from './arrangement.ts';
import type { Hit, Tone } from './arrangement.ts';
import { BEATS_PER_BAR, barsOf, tonicFrom } from './song.ts';
import type { Song } from './song.ts';
import { makeKit } from './synth/kit.ts';
import type { Drum, Kit } from './synth/kit.ts';
import { Master } from './synth/master.ts';
import { stereo } from './synth/oscillators.ts';
import type { Stereo } from './synth/oscillators.ts';
import { Echo, Room } from './synth/space.ts';
import { LONGEST_NOTE, Synth, addTo } from './synth/voice.ts';
import type { Desk } from './synth/voice.ts';

/** Seconds that the last chord rings after the last bar. */
const RING = 3;
/** The echo answers three sixteenths later. */
const ECHO_BEATS = 0.75;
const ROOM_SIZE = 0.55;
/** Beats that the mix takes to come back after a kick. */
const RECOVERY_BEATS = 0.85;

/** Level of each drum in the mix, and what it sends to the room. */
const DRUMS: Readonly<Record<Drum, { gain: number; room: number }>> = {
    kick: { gain: 0.5, room: 0 },
    snare: { gain: 0.32, room: 0.14 },
    clap: { gain: 0.34, room: 0.2 },
    hat: { gain: 0.36, room: 0 },
    openHat: { gain: 0.34, room: 0.05 },
    shaker: { gain: 0.5, room: 0.06 },
    stomp: { gain: 0.62, room: 0.22 },
    crash: { gain: 0.24, room: 0.15 },
    tom: { gain: 0.3, room: 0.15 },
    impact: { gain: 0.4, room: 0.3 },
    swell: { gain: 0.3, room: 0.1 },
};

class Studio {
    readonly #song: Song;
    readonly #rate: number;
    readonly #kit: Kit;
    readonly #synth: Synth;
    readonly #echo: Echo;
    readonly #room: Room;
    readonly #master: Master;
    readonly #desk: Desk;

    constructor(song: Song, sampleRate: number) {
        this.#song = song;
        this.#rate = sampleRate;
        this.#kit = makeKit(sampleRate, { ...BANDS[song.band].kick, note: tonicFrom(song, 28) });
        this.#synth = new Synth(sampleRate);
        this.#echo = new Echo(this.samplesIn(ECHO_BEATS));
        this.#room = new Room(sampleRate, ROOM_SIZE);
        this.#master = new Master(sampleRate, this.samplesIn(RECOVERY_BEATS));
        const length = this.samplesIn(BEATS_PER_BAR) + LONGEST_NOTE * sampleRate;
        const bus = () => stereo(length);
        this.#desk = { drums: bus(), bass: bus(), synths: bus(), echo: bus(), room: bus() };
    }

    /** Whole samples: two bars always meet without a gap. */
    samplesIn(beats: number) {
        return Math.round((beats * 60 * this.#rate) / this.#song.tempo);
    }

    playBar(index: number): Stereo {
        const { hits, tones } = writeBar(this.#song, index);
        const kicks = hits
            .filter(({ drum }) => drum === 'kick')
            .map(({ at }) => this.samplesIn(at))
            .toSorted((a, b) => a - b);
        for (const hit of hits) this.#hit(hit);
        for (const tone of tones) this.#play(tone);
        const start = index * BEATS_PER_BAR;
        return this.#takeOut(this.samplesIn(start + BEATS_PER_BAR) - this.samplesIn(start), kicks);
    }

    ring() {
        return this.#takeOut(RING * this.#rate, []);
    }

    #hit({ drum, at, velocity }: Hit) {
        const sound = this.#kit[drum];
        const { gain, room } = DRUMS[drum];
        // A swell ends on its beat; the others start there.
        const start = this.samplesIn(at) - (drum === 'swell' ? sound.left.length : 0);
        addTo(this.#desk.drums, sound, start, gain * velocity);
        if (room > 0) addTo(this.#desk.room, sound, start, gain * velocity * room);
    }

    #play({ bus, patch, midi, from, at, beats, velocity, brightness, wobble }: Tone) {
        const beat = 60 / this.#song.tempo;
        this.#synth.play(this.#desk, bus, patch, {
            midi,
            from,
            start: this.samplesIn(at),
            seconds: beats * beat,
            velocity,
            brightness,
            wobble: wobble / beat,
        });
    }

    /** What is ready leaves the desk; the end of the notes stays for the next bar. */
    #takeOut(length: number, kicks: readonly number[]) {
        const { echo, room, synths } = this.#desk;
        this.#echo.process(echo, synths, length);
        this.#room.process(room, synths, length);
        const sound = this.#master.mix(this.#desk, kicks, length);
        for (const { left, right } of Object.values(this.#desk) as Stereo[]) {
            for (const side of [left, right]) side.copyWithin(0, length).fill(0, side.length - length);
        }
        return sound;
    }
}

/** The bars of a song, in order, then the ring of its last chord. */
export function* renderSong(song: Song, sampleRate: number): Generator<Stereo> {
    const studio = new Studio(song, sampleRate);
    for (let bar = 0; bar < barsOf(song); bar += 1) yield studio.playBar(bar);
    yield studio.ring();
}
