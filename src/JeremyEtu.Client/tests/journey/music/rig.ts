// The score of Horizons on a fake audio graph, with the list of all that it has been asked to play.
import { controls } from '../../../Scripts/journey/music.ts';
import { createEngine } from '../../../Scripts/journey/music/engine.ts';
import type { Percussion } from '../../../Scripts/journey/music/instruments.ts';
import { pulseOf } from '../../../Scripts/journey/music/score.ts';
import { themeOf } from '../../../Scripts/journey/music/themes.ts';
import type { Note, Voices } from '../../../Scripts/journey/music/voices.ts';
import { audioRig, fakeAudio } from '../support/fake-audio.ts';

interface Hit {
    kind: Percussion | 'thump';
    at: number;
    volume: number;
}

/** The clock starts at 10 s, and the first step of a run is heard 0.05 s later. */
export const FIRST = 10.05;
const START = 10;

export function musicRig(biome = 'aube-des-dunes', recordings = false) {
    const rig = audioRig();
    using _audio = fakeAudio(rig, recordings);
    const context = new AudioContext();
    const switches: string[] = [];
    const engine = createEngine(context, context.destination, (id) => switches.push(id));
    const music = controls(engine);
    music.setBiome(biome);

    const notes: Note[] = [];
    const hits: Hit[] = [];
    const { play, percussion, thump } = engine.voices;
    const spies: Partial<Voices> = {
        play(note) {
            notes.push(note);
            play(note);
        },
        percussion(kind, at, volume) {
            hits.push({ kind, at, volume });
            percussion(kind, at, volume);
        },
        thump(at, volume, from) {
            hits.push({ kind: 'thump', at, volume });
            thump(at, volume, from);
        },
    };
    Object.assign(engine.voices, spies);

    /** Until this time, at sixty images a second; `each` runs before the music of every image. */
    function run(until: number, each?: () => void, { speed = 7, airborne = false, muted = false } = {}) {
        while (rig.context.currentTime < until) {
            rig.tick(Math.min(until, rig.context.currentTime + 1 / 60));
            each?.();
            music.update(speed, airborne, muted);
        }
    }
    const pulse = pulseOf(themeOf(biome).tempo, 0);
    return { ...rig, engine, music, notes, hits, switches, run, pulse, stepAt: (step: number) => FIRST + step * pulse };
}

export type MusicRig = ReturnType<typeof musicRig>;

/** Under a millisecond apart. */
export const near = (a: number, b: number) => Math.abs(a - b) < 0.001;
export const pitch = (note: number) => note % 12;
/** In milliseconds: the sums of the clock are never exact. */
export const heard = ({ at, ...note }: Note, from = START) => ({ ...note, at: Math.round((at - from) * 1000) });
