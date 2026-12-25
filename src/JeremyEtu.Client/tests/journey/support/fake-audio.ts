// A Web Audio graph without sound: it keeps its nodes and all that is asked of their parameters, and ends its sources
// when the clock passes their stop.
import assert from 'node:assert/strict';

export type ParamEvent = [kind: string, ...values: number[]];
export interface RigParam {
    value: number;
    events: ParamEvent[];
}
export interface RigNode {
    kind: string;
    outputs: RigNode[];
    disconnected: boolean;
    gain: RigParam;
    frequency: RigParam;
    Q: RigParam;
    pan: RigParam;
    playbackRate: RigParam;
    type?: string;
    started?: number;
    offset?: number | undefined;
    stopped?: number;
    ended?: boolean;
    onended?: () => void;
}
interface StartedNode extends RigNode {
    started: number;
}
export type AudioRig = ReturnType<typeof audioRig>;

function createParam(value: number) {
    const record = (kind: string) =>
        function (this: RigParam, target: number, ...times: number[]) {
            if (kind === 'exponential') assert.ok(target > 0, 'an exponential ramp never reaches zero');
            this.events.push([kind, target, ...times]);
            this.value = target;
        };
    return {
        value,
        events: [] as ParamEvent[],
        setValueAtTime: record('set'),
        linearRampToValueAtTime: record('linear'),
        exponentialRampToValueAtTime: record('exponential'),
        setTargetAtTime: record('target'),
        cancelScheduledValues(time: number) {
            this.events.push(['cancel', time]);
        },
    };
}

/** With the values that a browser gives them. */
const createParams = () => ({
    gain: createParam(1),
    frequency: createParam(350),
    Q: createParam(1),
    pan: createParam(0),
    playbackRate: createParam(1),
    delayTime: createParam(0),
    threshold: createParam(-24),
    knee: createParam(30),
    ratio: createParam(12),
    attack: createParam(0.003),
    release: createParam(0.25),
});

export function audioRig(state = 'running') {
    const nodes: RigNode[] = [];
    const sources: StartedNode[] = [];

    function node(kind: string) {
        const result = {
            ...createParams(),
            kind,
            outputs: [] as RigNode[],
            disconnected: false,
            connect(next: RigNode) {
                this.outputs.push(next);
                return next;
            },
            disconnect() {
                this.disconnected = true;
            },
        };
        nodes.push(result);
        return result;
    }

    function source(kind: string) {
        const result: RigNode = node(kind);
        return Object.assign(result, {
            start(time: number, offset?: number) {
                assert.equal(result.started, undefined, 'a source starts only once');
                sources.push(Object.assign(result, { started: time, offset }));
            },
            stop(time = context.currentTime) {
                assert.notEqual(result.started, undefined, 'a source that has not started cannot stop');
                result.stopped = time;
            },
        });
    }

    const context = {
        state,
        currentTime: 10,
        sampleRate: 100,
        destination: node('destination') as RigNode,
        createGain: () => node('gain') as RigNode,
        createBiquadFilter: () => node('filter') as RigNode,
        createStereoPanner: () => node('panner') as RigNode,
        createDynamicsCompressor: () => node('compressor') as RigNode,
        createDelay: () => node('delay') as RigNode,
        createConvolver: () => node('convolver') as RigNode,
        createOscillator: () => source('oscillator') as RigNode,
        createBufferSource: () => source('buffer') as RigNode,
        createBuffer(_channels: number, length: number, rate: number) {
            rig.buffers++;
            const data = new Float32Array(length);
            return { duration: length / rate, getChannelData: () => data };
        },
        resume: async () => {},
        close: async () => {},
    };
    const rig = {
        context,
        nodes,
        sources,
        /** How many have been made. */
        buffers: 0,
        /** Moves the clock, and ends the sources that have stopped. */
        tick: (time: number) => {
            context.currentTime = time;
            for (const item of sources) {
                if (item.ended || item.stopped === undefined || item.stopped > time) continue;
                item.ended = true;
                item.onended?.();
            }
        },
    };
    return rig;
}

/** Until the end of the scope, a new context gives this one, and no recording is found. */
export function fakeAudio({ context }: AudioRig): Disposable {
    const { AudioContext, OfflineAudioContext, fetch } = globalThis;
    const contextOf = function () {
        return context;
    };
    Object.assign(globalThis, {
        AudioContext: contextOf,
        OfflineAudioContext: contextOf,
        fetch: async () => {
            throw new Error('offline');
        },
    });
    return {
        [Symbol.dispose]() {
            Object.assign(globalThis, { AudioContext, OfflineAudioContext, fetch });
        },
    };
}
