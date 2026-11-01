// Graphe Web Audio enregistreur : nœuds, paramètres et tampons gardent leur historique.
import { required } from '../../Scripts/shared/required.ts';

export type ParamEvent = [kind: string, ...values: number[]];
export interface MockParam {
    value: number;
    events: ParamEvent[];
    setValueAtTime(value: number, time: number): void;
    linearRampToValueAtTime(value: number, time: number): void;
    exponentialRampToValueAtTime(value: number, time: number): void;
    setTargetAtTime(value: number, time: number, tau: number): void;
    cancelScheduledValues(time: number): void;
    cancelAndHoldAtTime(time: number): void;
}
export interface MockNode {
    kind: string;
    outputs: MockNode[];
    inputs: MockNode[];
    disconnected: boolean;
    connect(next: MockNode): MockNode;
    disconnect(): void;
    gain: MockParam;
    frequency: MockParam;
    Q: MockParam;
    pan: MockParam;
    playbackRate: MockParam;
    delayTime: MockParam;
    threshold: MockParam;
    knee: MockParam;
    ratio: MockParam;
    attack: MockParam;
    release: MockParam;
    type: string;
    buffer?: object;
    start?: (time: number, offset?: number) => void;
    stop?: (time: number) => void;
    started?: number;
    offset?: number | undefined;
    stopped?: number;
}
export interface MockBuffer {
    duration: number;
    numberOfChannels: number;
    getChannelData(index: number): Float32Array;
}
export interface MockContext {
    state: AudioContextState;
    currentTime: number;
    sampleRate: number;
    nodes: MockNode[];
    destination: MockNode;
    createGain(): MockNode;
    createBiquadFilter(): MockNode;
    createStereoPanner(): MockNode;
    createDynamicsCompressor(): MockNode;
    createDelay(): MockNode;
    createConvolver(): MockNode;
    createOscillator(): MockNode;
    createBufferSource(): MockNode;
    createBuffer(channels: number, length: number, rate: number): MockBuffer;
    decodeAudioData(tagged: { decoded: unknown }): Promise<unknown>;
    resume(): Promise<void>;
    close(): Promise<void>;
}
export type RecordingContext = Omit<AudioContext, keyof MockContext> & MockContext;
export interface RecordingOptions {
    sampleRate?: number;
    realBuffers?: boolean;
}

export const RATE = 48000;
// ---------------------------------------------------------------- mock graph
export function recordingContext({ sampleRate = RATE, realBuffers = false }: RecordingOptions = {}): RecordingContext {
    const nodes: MockNode[] = [];
    const param = (initial: number): MockParam => ({
        value: initial,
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
        setTargetAtTime(value, time, tau) {
            this.events.push(['target', value, time, tau]);
            this.value = value;
        },
        cancelScheduledValues(time) {
            this.events.push(['cancel', time]);
        },
        cancelAndHoldAtTime(time) {
            this.events.push(['hold', time]);
        },
    });
    const node = (kind: string, extra: Partial<MockNode> = {}): MockNode => {
        const result: MockNode = {
            kind,
            outputs: [],
            inputs: [],
            disconnected: false,
            connect(next: MockNode) {
                this.outputs.push(next);
                next.inputs?.push(this);
                return next;
            },
            disconnect() {
                this.disconnected = true;
            },
            gain: param(1),
            frequency: param(350),
            Q: param(1),
            pan: param(0),
            playbackRate: param(1),
            delayTime: param(0),
            threshold: param(-24),
            knee: param(30),
            ratio: param(12),
            attack: param(0.003),
            release: param(0.25),
            type: 'lowpass',
            ...extra,
        };
        nodes.push(result);
        return result;
    };
    const source = (kind: string) => {
        const result = node(kind);
        result.start = (time: number, offset?: number) => {
            result.started = time;
            result.offset = offset;
        };
        result.stop = (time: number) => {
            result.stopped = time;
        };
        return result;
    };
    const context: MockContext = {
        state: 'running',
        currentTime: 10,
        sampleRate,
        nodes,
        destination: node('destination'),
        createGain: () => node('gain'),
        createBiquadFilter: () => node('filter'),
        createStereoPanner: () => node('panner'),
        createDynamicsCompressor: () => node('compressor'),
        createDelay: () => node('delay'),
        createConvolver: () => node('room'),
        createOscillator: () => {
            const osc = source('oscillator');
            osc.type = 'sine';
            return osc;
        },
        createBufferSource: () => source('buffer'),
        createBuffer: (channels: number, length: number, rate: number): MockBuffer => {
            const data = Array.from({ length: channels }, () =>
                realBuffers ? new Float32Array(length) : new Float32Array(1)
            );
            return {
                duration: length / rate,
                numberOfChannels: channels,
                getChannelData: (index: number) => required(data[index], `channel ${index}`),
            };
        },
        decodeAudioData: async (tagged: { decoded: unknown }) => tagged.decoded,
        resume: async () => {},
        close: async () => {},
    };
    return context as unknown as RecordingContext;
}

// Automation value at `time` (set / linear / exponential / target as a step).
export function paramAt(param: MockParam, time: number) {
    let value = param.events.length ? 0 : param.value;
    let from: [number, number] | null = null;
    for (const [kind, ...args] of param.events) {
        if (kind === 'cancel' || kind === 'hold') continue;
        const target = required(args[0], 'target');
        const at = required(args[1], 'at');
        if (at > time) {
            if (from && kind === 'linear') return from[0] + ((target - from[0]) * (time - from[1])) / (at - from[1]);
            if (from && kind === 'exponential' && from[0] > 0 && target > 0) {
                return from[0] * (target / from[0]) ** ((time - from[1]) / (at - from[1]));
            }
            return value;
        }
        value = target;
        from = [target, at];
    }
    return value;
}
