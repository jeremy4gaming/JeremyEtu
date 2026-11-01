// Rig audio factice partagé par les tests de musique : graphe Web Audio simulé et stubs de l'état.
import { createMusic } from '../../Scripts/journey/Music.ts';
import type { createCombo } from '../../Scripts/journey/Combo.ts';
import type { createEventBus } from '../../Scripts/journey/meta/Events.ts';
import type { createSfx } from '../../Scripts/journey/Sfx.ts';
import {
    updateMusic as updateMusicOn,
    musicResolve as musicResolveOn,
    initAudio as initAudioOn,
    updateAmbient as updateAmbientOn,
    disposeAudio as disposeAudioOn,
    playSfx as playSfxOn,
    musicSting as musicStingOn,
    musicAccent as musicAccentOn,
    setSound as setSoundOn,
    setVolume as setVolumeOn,
    attachAudioEvents as attachAudioEventsOn,
} from '../../Scripts/journey/runtime/Audio.ts';
import type { AudioState } from '../../Scripts/journey/runtime/Audio.ts';
import type { ParamEvent, Volumes } from './journey-audio-levels.ts';

export interface FakeParam {
    value: number;
    events: ParamEvent[];
    setValueAtTime(value: number, time: number): void;
    linearRampToValueAtTime(value: number, time: number): void;
    exponentialRampToValueAtTime(value: number, time: number): void;
    setTargetAtTime(value: number, time: number): void;
    cancelScheduledValues(time: number): void;
}
// `to`, `started`, `stopped`, `offset` and `buffer` are only set once the code under test wires or starts the node.
export interface FakeNode {
    kind: string;
    disconnected: boolean;
    ended: boolean;
    to: FakeNode;
    started: number;
    stopped: number;
    offset: number;
    buffer: { duration: number };
    onended?: () => void;
    connect(next: FakeNode): FakeNode;
    disconnect(): void;
    start?: (time: number, offset?: number) => void;
    stop?: (time: number) => void;
    gain: FakeParam;
    frequency: FakeParam;
    pan: FakeParam;
    playbackRate: FakeParam;
    delayTime: FakeParam;
    threshold: FakeParam;
    knee: FakeParam;
    ratio: FakeParam;
    attack: FakeParam;
    release: FakeParam;
}
export interface FakeContext {
    currentTime: number;
    sampleRate: number;
    state: string;
    destination: FakeNode;
    createGain: () => FakeNode;
    createDynamicsCompressor: () => FakeNode;
    createDelay: () => FakeNode;
    createConvolver: () => FakeNode;
    createBuffer: (channels: number, length: number) => { duration: number; getChannelData: () => Float32Array };
    createBiquadFilter: () => FakeNode;
    createStereoPanner: () => FakeNode;
    createOscillator: () => FakeNode;
    createBufferSource: () => FakeNode;
    decodeAudioData: () => Promise<{ duration: number }>;
    resume: () => Promise<void>;
    close: () => Promise<void>;
}
export interface AudioRig {
    context: FakeContext;
    music: ReturnType<typeof createMusic>;
    nodes: FakeNode[];
    sources: FakeNode[];
    tick: (time: number) => void;
}
export type Music = AudioRig['music'];
export interface FakeLoop extends FakeNode {
    loopStart: number;
    loopEnd: number;
}
export type ChannelName =
    'windLevel' | 'windTone' | 'patter' | 'drizzle' | 'storm' | 'mist' | 'heat' | 'roar' | 'rumble' | 'roarTone';
export type FakeLayers = Record<ChannelName, { param: FakeParam }> & { sources: FakeLoop[]; nodes: FakeNode[] };
export interface FakeGraph {
    master: FakeNode;
    limiter: FakeNode | null;
    wind: FakeLoop;
    weather: FakeLayers;
}
export type Sfx = ReturnType<typeof createSfx>;
export interface StubState {
    sound: boolean;
    volumes: Partial<Volumes>;
    level: { id: string } | null;
    playing: boolean;
    paused: boolean;
    speed: number;
    weather: unknown;
    mode: string;
    storm: { enabled: boolean; danger: number; warn: number; lastChance: boolean; caught?: boolean };
    events: ReturnType<typeof createEventBus>;
    audio: FakeGraph;
    scoreMusic: Music;
    sfx: Sfx;
    sequence: { levelAt: (x: number) => { id: string } } | null;
    x: number;
    grounded: boolean;
    pumping: boolean;
    rail: object | null;
    wing: boolean;
    airRotation: number;
    spinDir: number;
    wipeout: number;
    combo: ReturnType<typeof createCombo>;
    musicIntensity: number;
    flow: { active: boolean; level: number };
}
export const stub = (init: object) => init as unknown as StubState;
export const onAudio =
    <A extends unknown[], R>(fn: (state: AudioState, ...args: A) => R) =>
    (state: Partial<StubState>, ...args: A): R =>
        fn(state as unknown as AudioState, ...args);
export const updateMusic = onAudio(updateMusicOn);
export const musicResolve = onAudio(musicResolveOn);
export const initAudio = onAudio(initAudioOn);
export const updateAmbient = onAudio(updateAmbientOn);
export const disposeAudio = onAudio(disposeAudioOn);
export const playSfx = onAudio(playSfxOn);
export const musicSting = onAudio(musicStingOn);
export const musicAccent = onAudio(musicAccentOn);
export const setSound = onAudio(setSoundOn);
export const setVolume = onAudio(setVolumeOn);
export const attachAudioEvents = onAudio(attachAudioEventsOn);
export const host = globalThis as unknown as { window: unknown; fetch: unknown };

export function audioRig(sampled = false, biome?: string): AudioRig {
    const nodes: FakeNode[] = [];
    const sources: FakeNode[] = [];
    const param = (): FakeParam => ({
        value: 0,
        events: [],
        setValueAtTime(value, time) {
            this.events.push(['set', value, time]);
            this.value = value;
        },
        linearRampToValueAtTime(value, time) {
            this.events.push(['linear', value, time]);
            this.value = value;
        },
        exponentialRampToValueAtTime(value, time) {
            this.events.push(['exponential', value, time]);
            this.value = value;
        },
        setTargetAtTime(value, time) {
            this.events.push(['target', value, time]);
            this.value = value;
        },
        cancelScheduledValues(time) {
            this.events.push(['cancel', time]);
        },
    });
    const node = (kind: string): FakeNode => {
        const result = {
            kind,
            disconnected: false,
            connect(next: FakeNode) {
                this.to = next;
                return next;
            },
            disconnect() {
                this.disconnected = true;
            },
            gain: param(),
            frequency: param(),
            pan: param(),
            playbackRate: param(),
            delayTime: param(),
            threshold: param(),
            knee: param(),
            ratio: param(),
            attack: param(),
            release: param(),
        } as Partial<FakeNode> as FakeNode;
        nodes.push(result);
        return result;
    };
    const source = (kind: string) => {
        const result = node(kind);
        result.start = (time: number, offset?: number) => {
            result.started = time;
            result.offset = offset as number;
            sources.push(result);
        };
        result.stop = (time: number) => {
            result.stopped = time;
        };
        return result;
    };
    const context: FakeContext = {
        currentTime: 10,
        sampleRate: 100,
        state: 'running',
        destination: node('destination'),
        createGain: () => node('gain'),
        createDynamicsCompressor: () => node('compressor'),
        createDelay: () => node('delay'),
        createConvolver: () => node('room'),
        createBuffer: (_channels: number, length: number) => ({
            duration: length / 100,
            getChannelData: () => new Float32Array(length),
        }),
        createBiquadFilter: () => node('filter'),
        createStereoPanner: () => node('panner'),
        createOscillator: () => source('oscillator'),
        createBufferSource: () => source('buffer'),
        decodeAudioData: async () => ({ duration: 2.5 }),
        resume: async () => {},
        close: async () => {},
    };
    // No sample bank: exercise the synth fallback and its shared graph cleanup.
    const previousFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
        sampled
            ? { ok: true, arrayBuffer: async () => new ArrayBuffer(4) }
            : Promise.reject(Error('offline'))) as unknown as typeof fetch;
    const music = createMusic(context as unknown as AudioContext, context.destination as unknown as AudioNode, biome);
    globalThis.fetch = previousFetch;
    return {
        context,
        music,
        nodes,
        sources,
        tick(time: number) {
            context.currentTime = time;
            for (const item of sources)
                if (item.stopped <= time && !item.ended) {
                    item.ended = true;
                    item.onended?.();
                }
        },
    };
}

// initAudio with the recording rig (window.AudioContext mocked), restored after.
export async function withAudio(state: StubState, body: (rig: AudioRig) => Promise<void>) {
    const rig = audioRig();
    const { context } = rig;
    context.state = 'running';
    context.resume = async () => {};
    context.close = async () => {};
    const previousWindow = host.window;
    const previousFetch = globalThis.fetch;
    host.window = {
        AudioContext: function AudioContext() {
            return context;
        },
    };
    globalThis.fetch = () => Promise.reject(Error('offline'));
    try {
        initAudio(state);
        await body(rig);
    } finally {
        host.window = previousWindow;
        globalThis.fetch = previousFetch;
    }
}
