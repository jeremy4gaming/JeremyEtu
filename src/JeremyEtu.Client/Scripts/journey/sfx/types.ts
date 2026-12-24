import type { FallCause } from '../combo.ts';
import type { RareEventId } from '../wildlife.ts';
import type { SfxName } from './tables.ts';

export interface SfxSpec {
    priority: number;
    level: number;
    gap: number;
    queue: number;
    max: number;
}

/** What a sound must know of the moment. Those that are not here are always the same. */
export interface SfxParams {
    /** From 0 to 1. */
    jump: { charge: number };
    landClean: { turns: number };
    wipeout: { cause: FallCause | null };
    /** Its step on the ladder, or null for the one that follows the last pickup. */
    pickup: { chainIndex: number | null };
    comboBank: { multiplier: number };
    grindJoint: { index: number; noteIndex: number };
    /** At the top of the jump, the cloth stays taut. */
    grab: { stretch: boolean };
    /** From 0 to 1. */
    glideLoop: { lift: number };
    rareEvent: { kind: RareEventId };
    carve: { speed: number; pump: boolean };
    /** Speed won, in u/s. */
    boost: { amount: number };
    spin: { turn: number; back: boolean };
    chain: { count: number; special: boolean };
    gapClear: { width: number; close: boolean };
    rockHit: { kind: 'rock' | 'pillar' };
    /** 1 and 2 as the storm draws near, 3 for the last chance. */
    stormWarn: { level: number };
}

/** What follows the name of a sound in a call. */
export type SfxArgs<K extends SfxName> = K extends keyof SfxParams ? [params: SfxParams[K]] : [];

/** How each sound is made, `at` a time of the audio clock. */
export type SfxBuilds = { [K in SfxName]: (voice: Voice, at: number, ...params: SfxArgs<K>) => void };

export interface CarveTargets {
    band: number;
    body: number;
    high: number;
    grit: number;
    grain: number;
    rate: number;
}

export interface Voice {
    name: SfxName;
    priority: number;
    start: number;
    end: number;
    out: GainNode;
    nodes: AudioNode[];
    sources: (AudioBufferSourceNode | OscillatorNode)[];
    /** Sources still playing. */
    live: number;
    stolen: boolean;
}

export interface SfxSynth {
    context: BaseAudioContext;
    /** Tonic (MIDI) of the biome. */
    root: number;
    random: () => number;
    spread: (amount: number) => number;
    cents: (amount: number) => number;
    noise: AudioBuffer;
    release: (voice: Voice) => void;
}
