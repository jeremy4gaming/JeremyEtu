// The sound of a browser, for Node: it plays nothing, and tells what it was asked.
import assert from 'node:assert/strict';

/** Refuses what a browser refuses: a value that is not a number, and a ramp down to zero. */
class Param {
    value: number;
    constructor(value = 1) {
        this.value = value;
    }
    setValueAtTime(value: number, time: number) {
        assert.ok(Number.isFinite(value) && time >= 0);
        this.value = value;
    }
    linearRampToValueAtTime = (value: number, time: number) => this.setValueAtTime(value, time);
    exponentialRampToValueAtTime(value: number, time: number) {
        assert.ok(value > 0);
        this.setValueAtTime(value, time);
    }
}

export interface Played {
    from: number;
    /** Seconds of the sound that were skipped. */
    skipped: number;
    to: number;
}
/** What was started since `installAudio`. */
export const played: Played[] = [];

export class FakeContext {
    state = 'suspended';
    currentTime = 3;
    baseLatency = 0;
    readonly sampleRate: number;
    readonly destination = {};
    constructor({ sampleRate }: { sampleRate: number }) {
        this.sampleRate = sampleRate;
    }
    /** What is heard now left the context a tenth of a second ago. */
    getOutputTimestamp = () => ({ contextTime: this.currentTime - 0.1, performanceTime: 1000 });
    createGain = () => new FakeNode(this);
    createDynamicsCompressor = () => new FakeNode(this);
    createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
    resume() {
        this.state = 'running';
        return Promise.resolve();
    }
    close = () => Promise.resolve();
}

class FakeNode {
    readonly context: FakeContext;
    readonly gain: Param;
    readonly frequency: Param;
    readonly playbackRate = new Param();
    readonly threshold = new Param();
    readonly ratio = new Param();
    readonly attack = new Param();
    readonly release = new Param();
    readonly #duration: number;
    #sound: Played | undefined;
    constructor(
        context: FakeContext,
        options: { gain?: number; frequency?: number; buffer?: { duration: number } } = {}
    ) {
        this.context = context;
        this.gain = new Param(options.gain);
        this.frequency = new Param(options.frequency);
        this.#duration = options.buffer?.duration ?? 0;
    }
    connect = (next: unknown) => next;
    start(from: number, skipped = 0) {
        assert.ok(from >= this.context.currentTime, 'nothing can start in the past');
        this.#sound = { from, skipped, to: from + this.#duration - skipped };
        played.push(this.#sound);
    }
    stop(to = this.context.currentTime) {
        if (this.#sound) this.#sound.to = Math.min(this.#sound.to || to, to);
    }
}

export class FakeWorker extends EventTarget {
    static last: FakeWorker;
    asked: unknown;
    constructor() {
        super();
        FakeWorker.last = this;
    }
    postMessage = (message: unknown) => (this.asked = message);
    terminate() {}
    /** Bars of one second. */
    give(bars: number) {
        const left = new Float32Array(48_000);
        for (let bar = 0; bar < bars; bar += 1) {
            this.dispatchEvent(Object.assign(new Event('message'), { data: { left, right: left } }));
        }
    }
}

class FakeBuffer {
    readonly duration: number;
    constructor({ length, sampleRate }: { length: number; sampleRate: number }) {
        this.duration = length / sampleRate;
    }
    copyToChannel() {}
}

export function installAudio() {
    played.length = 0;
    Object.assign(globalThis, {
        AudioContext: FakeContext,
        GainNode: FakeNode,
        OscillatorNode: FakeNode,
        BiquadFilterNode: FakeNode,
        AudioBufferSourceNode: FakeNode,
        AudioBuffer: FakeBuffer,
        Worker: FakeWorker,
    });
}
