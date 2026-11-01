import { MIN_DWELL_STEPS } from './score.ts';
import { flowShape, moodShape, stormShape } from './shapes.ts';
import { biomeOf, THEMES } from './themes.ts';
import type { MixGraph } from './mixBus.ts';
import { required } from '../../shared/required.ts';
import type { VoiceBank } from './voices.ts';
import type {
    FlowShape,
    HeldVoice,
    MoodShape,
    PendingStep,
    SampleBank,
    StormShapeValues,
    Theme,
    Transition,
    WantedTransition,
} from './types.ts';
import { TRANSITION_BARS } from './transition.ts';

// État d'ordonnancement partagé par les modules : champs mutables, mis à jour sur place.
export interface Engine {
    context: AudioContext;
    samples: SampleBank;
    graph: MixGraph;
    voices: VoiceBank;
    biomeId: string;
    theme: Theme;
    nextTime: number;
    step: number;
    running: boolean;
    paused: boolean;
    wasMuted: boolean;
    remaining: number;
    requested: number;
    requestStep: number;
    level: number;
    levelStep: number;
    direction: number;
    urgent: boolean;
    mixPulse: number;
    mixBright: number;
    mixDrums: number;
    mixArp: number;
    mixPad: number;
    mixOstinato: number;
    mixHeart: number;
    lastPulse: number;
    lastSting: number;
    wanted: WantedTransition;
    transition: Transition | null;
    origin: number;
    cueThin: number;
    cueTempo: number;
    coda: boolean;
    codaEnd: number;
    duckDepth: number;
    duckEnd: number;
    pending: PendingStep[];
    heldVoices: HeldVoice[];
    mood: { brightness: number; density: number };
    shape: MoodShape;
    flowTarget: FlowShape;
    stormTarget: StormShapeValues;
}

export function createEngine(
    context: AudioContext,
    samples: SampleBank,
    graph: MixGraph,
    voices: VoiceBank,
    biome: string
): Engine {
    const biomeId = biomeOf(biome);
    const theme = required(THEMES[biomeId], 'THEMES[biomeId]');
    const mood = { brightness: 0.5, density: 0.5 };
    return {
        context,
        samples,
        graph,
        voices,
        biomeId,
        theme,
        nextTime: 0,
        step: 0,
        running: false,
        paused: false,
        wasMuted: false,
        remaining: 0,
        requested: 0,
        requestStep: 0,
        level: 0,
        levelStep: -MIN_DWELL_STEPS,
        direction: 0,
        urgent: false,
        mixPulse: 0,
        mixBright: 0,
        mixDrums: 0,
        mixArp: 0,
        mixPad: 0,
        mixOstinato: 0,
        mixHeart: 0,
        lastPulse: 60 / theme.tempo / 2,
        lastSting: -Infinity,
        wanted: { id: biomeId, bars: TRANSITION_BARS, onSwitch: null },
        transition: null,
        origin: 0,
        cueThin: 0,
        cueTempo: theme.tempo,
        coda: false,
        codaEnd: -Infinity,
        duckDepth: 0,
        duckEnd: -Infinity,
        pending: [],
        heldVoices: [],
        mood,
        shape: moodShape(mood.brightness, mood.density),
        flowTarget: flowShape(0),
        stormTarget: stormShape(0),
    };
}
