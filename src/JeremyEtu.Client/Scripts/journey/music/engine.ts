// The score of a run, from its start to its end. The audio clock plays the notes: scheduler.ts hands them over a moment
// ahead, so that a slow image is never heard.
import type { Bank } from './bank.ts';
import type { Climb } from './form.ts';
import type { Jump } from './jump.ts';
import { createMixBus, type MixBus } from './mix-bus.ts';
import { applyTone, stormOf, type Storm } from './mood.ts';
import type { Chord } from './notation.ts';
import type { Level } from './parts.ts';
import type { Theme } from './theme.ts';
import { THEMES } from './themes.ts';
import { createVoices, type HeldNote, type Voices } from './voices.ts';

/** Where the score is, with all that has been decided on the way. */
export interface Cursor {
    /** Of the next step, on the audio clock. */
    time: number;
    theme: Theme;
    section: number;
    /** How many times the theme has gone through its sections. */
    pass: number;
    /** In the section, and the one that it has been opened at. */
    step: number;
    first: number;
    climb: Climb | null;
    /** Null on the sand. */
    jump: Jump | null;
    /** The speed that the tempo follows. Null before the first step. */
    speed: number | null;
    level: Level;
    /** Steps since a lower level has been asked for. */
    patience: number;
    /** On its way to the level, and to the tension of the storm. */
    intensity: number;
    menace: number;
    /** When the big drums last struck, for a landing or a crest. */
    struck: number;
}

/** A step handed over to the audio clock. */
export interface Step {
    /** Where the score was: a pause goes back there, as long as the step has not been heard. */
    readonly before: Readonly<Cursor>;
    readonly chord: Chord;
    readonly pulse: number;
}

/** What each run starts from. */
interface Run {
    phase: 'stopped' | 'playing' | 'paused';
    /** Of a Zen run: never the whole orchestra, and softer drums. */
    calm: boolean;
    muted: boolean;
    cursor: Cursor;
    queue: Step[];
    /** Of a pause: the time left before the next step, and the notes that go on after it. */
    remaining: number;
    held: HeldNote[];
    storm: Storm;
}

export interface Engine extends Run {
    readonly context: AudioContext;
    /** Null until all the recordings have come. */
    readonly bank: () => Bank | null;
    readonly bus: MixBus;
    readonly voices: Voices;
    /** Told the landscape whose theme takes over, a moment before it is heard. After a pause, it can be told again. */
    readonly onSwitch: (biome: string) => void;
    /** Of the next run. During one, the road tells what comes. */
    wanted: Theme;
    /** Of the weather. */
    brightness: number;
    lastSting: number;
}

/** In seconds. A run that ends lets its last notes go. */
export const FADE = { pause: 0.04, end: 0.9 };

const freshRun = (theme: Theme, time: number, calm: boolean): Run => ({
    phase: 'stopped',
    calm,
    muted: false,
    cursor: {
        time,
        theme,
        section: 0,
        pass: 0,
        step: 0,
        first: 0,
        climb: null,
        jump: null,
        speed: null,
        level: 1,
        patience: 0,
        intensity: 1,
        menace: 0,
        struck: -Infinity,
    },
    queue: [],
    remaining: 0,
    held: [],
    storm: stormOf(0, 0),
});

export function createEngine(
    context: AudioContext,
    destination: AudioNode,
    onSwitch: Engine['onSwitch'],
    bank: Engine['bank']
): Engine {
    const bus = createMixBus(context, destination);
    const [theme] = THEMES;
    return {
        ...freshRun(theme, 0, false),
        context,
        bank,
        bus,
        voices: createVoices(context, bus, bank),
        onSwitch,
        wanted: theme,
        brightness: 0.5,
        lastSting: -Infinity,
    };
}

export function start(e: Engine, calm: boolean) {
    e.voices.silence(FADE.pause);
    Object.assign(e, freshRun(e.wanted, e.context.currentTime + 0.1, calm));
    e.phase = 'playing';
    applyTone(e, 0.3);
}

/** The steps that nobody has heard are taken back, with what they had decided. */
export function pause(e: Engine) {
    if (e.phase !== 'playing') return;
    e.phase = 'paused';
    forgetHeard(e);
    e.cursor = e.queue[0]?.before ?? e.cursor;
    e.queue = [];
    e.remaining = Math.max(0, e.cursor.time - e.context.currentTime);
    e.held = e.voices.sounding();
    e.voices.silence(FADE.pause);
}

export function resume(e: Engine) {
    if (e.phase !== 'paused') return;
    e.phase = 'playing';
    e.cursor = { ...e.cursor, time: e.context.currentTime + e.remaining, struck: -Infinity };
    for (const note of e.held) e.voices.pickUp(note);
}

export function stop(e: Engine) {
    e.phase = 'stopped';
    e.voices.silence(FADE.end);
}

export function dispose(e: Engine) {
    stop(e);
    e.bus.dispose();
}

/** The steps whose time has come can no longer be taken back. */
export function forgetHeard({ queue, context }: Engine) {
    while (queue[0] && queue[0].before.time < context.currentTime) queue.shift();
}
