import assert from 'node:assert/strict';
import { createSfx } from '../../../Scripts/journey/sfx.ts';
import { EVENTS, type SfxName } from '../../../Scripts/journey/sfx/tables.ts';
import { required } from '../../../Scripts/shared/required.ts';
import type { SfxArgs } from '../../../Scripts/journey/sfx/types.ts';

// A minimal audio rig (it records nodes, parameters and sources), shared by the sound effect tests.

export const SFX_EVENTS = Object.keys(EVENTS) as SfxName[];

export type ParamEvent = [kind: string, ...values: number[]];
export interface RigParam {
    value: number;
    events: ParamEvent[];
    setValueAtTime(value: number, time: number): void;
    linearRampToValueAtTime(value: number, time: number): void;
    exponentialRampToValueAtTime(value: number, time: number): void;
    setTargetAtTime(value: number, time: number): void;
    cancelScheduledValues(time: number): void;
}
export interface RigNode {
    kind: string;
    outputs: RigNode[];
    disconnected: boolean;
    connect(next: RigNode): RigNode;
    disconnect(): void;
    gain: RigParam;
    frequency: RigParam;
    Q: RigParam;
    pan: RigParam;
    playbackRate: RigParam;
    type?: string;
    start?: (time: number, offset?: number) => void;
    stop?: (time?: number) => void;
    started?: number;
    offset?: number | undefined;
    stopped?: number;
    ended?: boolean;
    onended?: () => void;
}
interface RigContext {
    state: string;
    currentTime: number;
    sampleRate: number;
    destination: RigNode;
    createGain(): RigNode;
    createBiquadFilter(): RigNode;
    createOscillator(): RigNode;
    createBufferSource(): RigNode;
    createBuffer(channels: number, length: number, rate: number): { duration: number; getChannelData(): Float32Array };
    createStereoPanner(): RigNode;
}
export interface AudioRig {
    context: RigContext;
    nodes: RigNode[];
    sources: StartedNode[];
    buffers: number;
    tick(time: number): void;
}
interface StartedNode extends RigNode {
    started: number;
}
export type Sfx = ReturnType<typeof createSfx>;
export type Built = { played: boolean; created: RigNode[] };

export function defined<T>(value: T | null | undefined): T {
    assert.ok(value !== null && value !== undefined);
    return value;
}

// Deterministic PRNG (mulberry32) to inject as the variation source.
export function sfxOn(
    rig: AudioRig,
    random?: () => number,
    maxVoices?: number,
    destination: RigNode = rig.context.destination
) {
    return createSfx(
        rig.context as unknown as BaseAudioContext,
        destination as unknown as AudioNode,
        random,
        maxVoices
    );
}

export function seeded(seed: number) {
    let value = seed >>> 0;
    return () => {
        value = (value + 0x6d2b79f5) >>> 0;
        let t = value;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
export function audioRig(state = 'running'): AudioRig {
    const nodes: RigNode[] = [];
    const sources: StartedNode[] = [];
    const param = (initial: number): RigParam => ({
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
            assert.ok(value > 0, 'exponential ramps must never target zero');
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
    const node = (kind: string): RigNode => {
        const result: RigNode = {
            kind,
            outputs: [],
            disconnected: false,
            connect(next) {
                this.outputs.push(next);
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
        };
        nodes.push(result);
        return result;
    };
    const source = (kind: string) => {
        const result = node(kind);
        result.start = (time, offset) => {
            assert.equal(result.started, undefined, 'a source may start only once');
            result.started = time;
            result.offset = offset;
            sources.push(result as StartedNode);
        };
        result.stop = (time?: number) => {
            assert.notEqual(result.started, undefined, 'stop before start throws in browsers');
            result.stopped = time ?? context.currentTime;
        };
        return result;
    };
    const context: RigContext = {
        state,
        currentTime: 10,
        sampleRate: 100,
        destination: node('destination'),
        createGain: () => node('gain'),
        createBiquadFilter: () => node('filter'),
        createStereoPanner: () => node('panner'),
        createOscillator: () => source('oscillator'),
        createBufferSource: () => source('buffer'),
        createBuffer: (_channels: number, length: number, rate: number) => {
            rig.buffers++;
            const data = new Float32Array(length);
            return { duration: length / rate, getChannelData: () => data };
        },
    };
    const rig: AudioRig = {
        context,
        nodes,
        sources,
        buffers: 0,
        // Advance the audio clock and fire onended for every source that has stopped.
        tick(time: number) {
            context.currentTime = time;
            for (const item of sources) {
                if (!item.ended && item.stopped !== undefined && item.stopped <= time) {
                    item.ended = true;
                    item.onended?.();
                }
            }
        },
    };
    return rig;
}
/** An ordinary call of each sound. */
export const PARAMS: { [K in SfxName]: SfxArgs<K> } = {
    jump: [{ charge: 0.7 }],
    landOrdinary: [],
    landClean: [{ turns: 2 }],
    landDifficult: [],
    wipeout: [{ cause: null }],
    pickup: [{ chainIndex: 3 }],
    comboBank: [{ multiplier: 5 }],
    comboLost: [],
    skyway: [],
    milestone: [],
    act: [],
    pause: [],
    resume: [],
    grindStart: [],
    grindJoint: [{ index: 2, noteIndex: 4 }],
    cadence: [],
    grab: [{ stretch: false }],
    glideOpen: [],
    glideLoop: [{ lift: 0.7 }],
    glideClose: [],
    thermalNear: [],
    rareEvent: [{ kind: 'fogbow' }],
    carve: [{ speed: 30, pump: true }],
    perfect: [],
    boost: [{ amount: 3 }],
    spin: [{ turn: 2, back: false }],
    chain: [{ count: 6, special: true }],
    closeCall: [],
    gapClear: [{ width: 8, close: true }],
    rockHit: [{ kind: 'pillar' }],
    flowStart: [],
    flowEnd: [],
    stormWarn: [{ level: 3 }],
    stormCaught: [],
};
export function pickupPitches(
    rig: AudioRig,
    sfx: Sfx,
    times: number[],
    chainIndex: (index: number) => number | null = () => null
) {
    return times.map((time, index) => {
        rig.tick(time);
        const before = rig.nodes.length;
        assert.equal(sfx.play('pickup', { chainIndex: chainIndex(index) }), true);
        return firstValue(defined(rig.nodes.slice(before).find((item) => item.kind === 'oscillator')).frequency);
    });
}
export function firstValue(param: RigParam) {
    return required(required(param.events[0], 'first event of a param')[1], 'first value of a param');
}
// Envelope value at `time` from recorded set/exponential automation events.
export function envelopeAt(events: ParamEvent[], time: number) {
    let value = 0;
    let previous: [number, number] | null = null;
    for (const [kind, target, at] of events) {
        const level = required(target, `${kind} target`);
        const when = required(at, `${kind} time`);
        if (when > time) {
            if (kind === 'exponential' && previous) {
                const ratio = (time - previous[1]) / (when - previous[1]);
                return previous[0] * (level / previous[0]) ** ratio;
            }
            return value;
        }
        value = level;
        previous = [level, when];
    }
    return value;
}
export const cents = (pitch: number, midi: number) =>
    Math.abs(1200 * Math.log2(pitch / (440 * 2 ** ((midi - 69) / 12))));
export const fundamentals = (created: RigNode[]) =>
    created.filter((item) => item.kind === 'oscillator').map((item) => firstValue(item.frequency));
export const lastEvent = (param: RigParam) => defined(param.events.at(-1));
export const eventValue = (event: ParamEvent) => required(event[1], `${event[0]} value`);
export const eventTime = (event: ParamEvent) => required(event[2], `${event[0]} time`);
export const startOf = (node: RigNode) => required(node.started, `${node.kind} start`);
export const stopOf = (node: RigNode) => required(node.stopped, `${node.kind} stop`);
export function itemAt<T>(items: readonly T[], index: number): T {
    return required(items[index], `items[${index}] of ${items.length}`);
}
export const midiPitch = (frequency: number) => 69 + 12 * Math.log2(frequency / 440);
export function built<K extends SfxName>(rig: AudioRig, sfx: Sfx, name: K, ...params: SfxArgs<K>): Built {
    const before = rig.nodes.length;
    const played = sfx.play(name, ...params);
    return { played, created: rig.nodes.slice(before) };
}
