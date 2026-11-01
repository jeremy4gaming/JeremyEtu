// An adaptive score played by a small Web Audio ensemble. All voices are
// scheduled on the audio clock (not the render clock) to keep the rhythm tight.
// La partition est assemblée à partir des modules de ./music/.
import { loadInstrumentSamples } from './InstrumentSamples.ts';
import { createEngine } from './music/engine.ts';
import { getFlow, getStorm, setFlow, setMood, setStorm } from './music/mood.ts';
import { createMixGraph } from './music/mixBus.ts';
import { dispose, pause, resume, start, stop } from './music/lifecycle.ts';
import { accent, duck, resolve, sting } from './music/cues.ts';
import { setIntensity } from './music/intensity.ts';
import { update } from './music/scheduler.ts';
import { getTransition, setBiome, transitionTo } from './music/transition.ts';
import { createVoiceBank } from './music/voices.ts';
import type { MoodOptions, TransitionOptions } from './music/types.ts';

export { THEMES } from './music/themes.ts';
export {
    INTENSITY,
    MIN_DWELL_STEPS,
    FALL_GRACE_STEPS,
    INTENSITY_SPEED,
    intensityLevel,
    scoreAt,
} from './music/score.ts';
export { FLOW_LEVELS, flowShape, STORM_SHAPE, stormShape } from './music/shapes.ts';
export { inSampleRange, stingLift } from './music/instruments.ts';
export type {
    Theme,
    SwitchHook,
    Transition,
    Sample,
    Continuation,
    HeldVoice,
    Voice,
    PendingStep,
    FlowShape,
    StormShapeValues,
    MoodShape,
} from './music/types.ts';

export function createMusic(context: AudioContext, destination: AudioNode, biome = 'aube-des-dunes') {
    const samples = loadInstrumentSamples(context);
    const graph = createMixGraph(context, destination);
    const voices = createVoiceBank(context, graph, samples);
    const e = createEngine(context, samples, graph, voices, biome);
    return {
        start: () => start(e),
        pause: () => pause(e),
        resume: () => resume(e),
        setBiome: (id: string) => setBiome(e, id),
        transitionTo: (id: string, options?: TransitionOptions) => transitionTo(e, id, options),
        update: (speed: number, airborne: boolean, muted: boolean) => update(e, speed, airborne, muted),
        accent: () => accent(e),
        setIntensity: (value: number) => setIntensity(e, value),
        sting: (kind: string) => sting(e, kind),
        resolve: () => resolve(e),
        duck: (db?: number, hold?: number) => duck(e, db, hold),
        getIntensity: () => e.level,
        getTransition: () => getTransition(e),
        getBiome: () => e.biomeId,
        setMood: (options?: MoodOptions) => setMood(e, options),
        getMood: () => ({ ...e.mood }),
        setFlow: (value: number, gentle?: boolean) => setFlow(e, value, gentle),
        getFlow: () => getFlow(e),
        setStorm: (danger: number, tension?: number) => setStorm(e, danger, tension),
        getStorm: () => getStorm(e),
        stop: () => stop(e),
        dispose: () => dispose(e),
    };
}
