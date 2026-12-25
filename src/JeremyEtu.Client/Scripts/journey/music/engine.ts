// The score of a run, from its start to its end. The audio clock plays the notes: scheduler.ts hands them over a moment
// ahead, so that a slow image is never heard.
import { NO_LAYERS, PATIENCE, type Layers, type Level } from './intensity.ts';
import { createMixBus, type MixBus } from './mix-bus.ts';
import { applyTone, moodOf, stormOf, type Mood, type StormPressure } from './mood.ts';
import { loadSamples } from './samples.ts';
import { pulseOf } from './score.ts';
import { THEMES, type Theme } from './themes.ts';
import type { Transition } from './transition.ts';
import { createVoices, type HeldNote, type Voices } from './voices.ts';

/** Where the score is, with all that has been decided on the way. */
interface Cursor {
    step: number;
    /** Of the step, on the audio clock. */
    time: number;
    theme: Theme;
    /** The step on which the theme began. */
    origin: number;
    transition: Transition | null;
    level: Level;
    /** The step of its last change, and whether it was a rise. */
    levelStep: number;
    rising: boolean;
    layers: Readonly<Layers>;
}

/** A step handed over to the audio clock. */
interface QueuedStep {
    /** Where the score was: a pause goes back there, as long as the step has not been heard. */
    before: Cursor;
    theme: Theme;
    bar: number;
}

/** What each run starts from. */
interface Run {
    phase: 'stopped' | 'playing' | 'paused';
    muted: boolean;
    cursor: Cursor;
    queue: QueuedStep[];
    /** The length of the last step. */
    pulse: number;
    /** Of a pause: the time left before the next step, and the notes that go on after it. */
    remaining: number;
    held: HeldNote[];
    /** The level asked for, and since which step. */
    request: { level: Level; step: number; urgent: boolean };
    flow: { level: number; gentle: boolean };
    storm: StormPressure;
}

export interface Engine extends Run {
    readonly context: AudioContext;
    readonly samples: ReturnType<typeof loadSamples>;
    readonly bus: MixBus;
    readonly voices: Voices;
    /** Told the landscape whose theme takes over, a moment before it is heard. After a pause, it can be told again. */
    readonly onSwitch: (biome: string) => void;
    /** The theme asked for: at once for the next run, with a transition for the one under way. */
    wanted: Theme;
    mood: Mood;
    lastSting: number;
}

const freshRun = (theme: Theme, time: number): Run => ({
    phase: 'stopped',
    muted: false,
    cursor: {
        step: 0,
        time,
        theme,
        origin: 0,
        transition: null,
        level: 0,
        levelStep: -PATIENCE,
        rising: false,
        layers: NO_LAYERS,
    },
    queue: [],
    pulse: pulseOf(theme.tempo, 0),
    remaining: 0,
    held: [],
    request: { level: 0, step: 0, urgent: false },
    flow: { level: 0, gentle: false },
    storm: stormOf(0, 0),
});

export function createEngine(context: AudioContext, destination: AudioNode, onSwitch: Engine['onSwitch']): Engine {
    const samples = loadSamples(context);
    const bus = createMixBus(context, destination);
    const [theme] = THEMES;
    return {
        ...freshRun(theme, 0),
        context,
        samples,
        bus,
        voices: createVoices(context, bus, samples.bank),
        onSwitch,
        wanted: theme,
        mood: moodOf(0.5, 0.5),
        lastSting: -Infinity,
    };
}

export function start(e: Engine) {
    e.voices.silence();
    Object.assign(e, freshRun(e.wanted, e.context.currentTime + 0.05));
    e.phase = 'playing';
    e.bus.open(e.mood.room);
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
    e.voices.silence();
    e.bus.close();
}

export function resume(e: Engine) {
    if (e.phase !== 'paused') return;
    e.phase = 'playing';
    e.cursor.time = e.context.currentTime + e.remaining;
    e.bus.open(e.mood.room);
    for (const note of e.held) e.voices.pickUp(note);
}

export function stop(e: Engine) {
    e.phase = 'stopped';
    e.voices.silence();
    e.bus.close();
}

export function dispose(e: Engine) {
    stop(e);
    e.samples.dispose();
    e.bus.dispose();
}

/** The steps whose time has come can no longer be taken back. */
export function forgetHeard({ queue, context }: Engine) {
    while (queue[0] && queue[0].before.time < context.currentTime) queue.shift();
}
