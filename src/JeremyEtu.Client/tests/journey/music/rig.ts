// The score of Horizons on a fake audio graph, with the list of all that it has been asked to play.
import { controls } from '../../../Scripts/journey/music.ts';
import { DESK_NAMES } from '../../../Scripts/journey/music/bank.ts';
import type { Desk } from '../../../Scripts/journey/music/desks.ts';
import { createEngine } from '../../../Scripts/journey/music/engine.ts';
import type { Road } from '../../../Scripts/journey/music/road.ts';
import type { Note } from '../../../Scripts/journey/music/voices.ts';
import { audioRig, fakeAudio } from '../support/fake-audio.ts';

/** The clock starts at 10 s, and the first step of a run is heard 0.1 s later. */
export const START = 10;
export const FIRST = 10.1;

const BANK = new Map(DESK_NAMES.map((desk) => [desk, { duration: 60 } as AudioBuffer]));

export function musicRig(biome = 'aube-des-dunes') {
    const rig = audioRig();
    using _audio = fakeAudio(rig);
    const context = new AudioContext();
    const switches: string[] = [];
    const recordings: { bank: typeof BANK | null } = { bank: BANK };
    const engine = createEngine(
        context,
        context.destination,
        (id) => switches.push(id),
        () => recordings.bank
    );
    const music = controls(engine);
    music.setBiome(biome);

    const notes: Note[] = [];
    const { play } = engine.voices;
    engine.voices.play = (note) => {
        notes.push(note);
        play(note);
    };

    /** On the sand, at the second level, far from any crest. */
    const flat: Road = {
        speed: 18,
        chain: 0,
        flow: false,
        fallen: false,
        flight: null,
        height: 0.4,
        crest: Infinity,
        beyond: biome,
    };
    /** Until this time, at sixty images a second. `road` is what the run changes, from one step to the next. */
    function run(until: number, road: (now: number) => Partial<Road> = () => ({}), muted = false) {
        while (rig.context.currentTime < until) {
            rig.tick(Math.min(until, rig.context.currentTime + 1 / 60));
            music.update(() => ({ ...flat, ...road(rig.context.currentTime) }), muted);
        }
    }
    const heardOn = (...desks: Desk[]) => notes.filter(({ desk }) => desks.includes(desk));
    return { ...rig, engine, music, notes, recordings, switches, run, heardOn };
}

export type MusicRig = ReturnType<typeof musicRig>;

export const near = (a: number, b: number, gap = 0.001) => Math.abs(a - b) < gap;
/** In milliseconds: the sums of the clock are never exact. */
export const heard = ({ at, ...note }: Note, from = START) => ({ ...note, at: Math.round((at - from) * 1000) });
