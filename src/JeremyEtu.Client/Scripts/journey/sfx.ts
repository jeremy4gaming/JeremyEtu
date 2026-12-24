// The sounds of Horizons, made on demand from oscillators and one buffer of noise: no recording, nothing from elsewhere.
// Each one plays once into the bus that it is given, then lets go of all its nodes. The two sustained ones, the wing and
// the carve, are renewed at each call (sfx/loops.ts). Between two calls, nothing runs.
import { required } from '../shared/required.ts';
import { rethrowLater } from '../shared/rethrow-later.ts';
import { createFlowBuilds } from './sfx/flow-builds.ts';
import { createLoops } from './sfx/loops.ts';
import { createPrimitives } from './sfx/primitives.ts';
import { createRareBuilds } from './sfx/rare-builds.ts';
import { createRideBuilds } from './sfx/ride-builds.ts';
import { EVENTS, rootOf, type SfxName } from './sfx/tables.ts';
import type { SfxArgs, SfxBuilds, SfxSpec, SfxSynth, Voice } from './sfx/types.ts';
import { createWingBuilds } from './sfx/wing-builds.ts';

export { rootOf, type SfxName } from './sfx/tables.ts';
export type { SfxArgs } from './sfx/types.ts';

/** Its own generator: it takes nothing from the one that varies the sounds, and the tests hear the same thing twice. */
function createNoise(context: BaseAudioContext) {
    const buffer = context.createBuffer(1, Math.floor(context.sampleRate * 1.5), context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x2f6b1d;
    for (let index = 0; index < data.length; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[index] = seed / 2147483648 - 1;
    }
    return buffer;
}

export function createSfx(
    context: BaseAudioContext,
    destination: AudioNode,
    random: () => number = Math.random,
    maxVoices = 10
) {
    let disposed = false;
    const bus = context.createGain();
    bus.connect(destination);
    const voices = new Set<Voice>();
    const lastStart = new Map<SfxName, number>();
    const counters = { played: 0, dropped: 0, stolen: 0 };
    const spread = (amount: number) => (random() * 2 - 1) * amount;
    const synth: SfxSynth = {
        context,
        root: rootOf(undefined),
        random,
        spread,
        cents: (amount) => 2 ** (spread(amount) / 1200),
        noise: createNoise(context),
        release,
    };
    const prims = createPrimitives(synth);
    const loops = createLoops(synth, prims);
    const builds: SfxBuilds = {
        ...createRideBuilds(synth, prims),
        ...createWingBuilds(synth, prims),
        ...createFlowBuilds(synth, prims),
        ...createRareBuilds(synth, prims),
        ...loops.builds,
    };

    function createVoice(name: SfxName, spec: SfxSpec, at: number): Voice {
        const out = context.createGain();
        out.gain.value = spec.level * (1 + spread(0.08));
        const panner = context.createStereoPanner();
        panner.pan.value = spread(0.18);
        out.connect(panner).connect(bus);
        return {
            name,
            priority: spec.priority,
            start: at,
            end: at,
            out,
            nodes: [out, panner],
            sources: [],
            live: 0,
            stolen: false,
        };
    }

    function release(voice: Voice) {
        voices.delete(voice);
        loops.forget(voice);
        for (const node of voice.nodes) node.disconnect();
    }

    /** A quick fade: its place is needed. */
    function steal(voice: Voice, now: number) {
        voice.stolen = true;
        loops.forget(voice);
        counters.stolen++;
        voice.out.gain.cancelScheduledValues(now);
        voice.out.gain.setTargetAtTime(0, now, 0.012);
        voice.end = Math.min(voice.end, now + 0.05);
        for (const source of voice.sources) source.stop(now + 0.05);
    }

    const audible = (now: number) => [...voices].filter((voice) => !voice.stolen && voice.end > now);

    // The end of a source is not always announced: the clock may have been stopped during its last notes.
    function prune(now: number) {
        for (const voice of voices) if (voice.end + 0.5 < now) release(voice);
    }

    function admit(name: SfxName, spec: SfxSpec, now: number) {
        const live = audible(now);
        const same = live.filter((voice) => voice.name === name).sort((a, b) => a.start - b.start);
        if (same.length >= spec.max) {
            steal(required(same[0], 'same[0]'), now);
            return true;
        }
        if (live.length < maxVoices) return true;
        const victim = live
            .filter((voice) => voice.priority <= spec.priority)
            .sort((a, b) => a.priority - b.priority || a.start - b.start)[0];
        if (!victim) return false;
        steal(victim, now);
        return true;
    }

    /** Null when the last one of the same name is too close. Nothing is built before this: a sound asked too often is cheap. */
    function startTime(name: SfxName, spec: SfxSpec, now: number) {
        const at = now + 0.004 + random() * 0.006;
        const earliest = (lastStart.get(name) ?? -Infinity) + spec.gap;
        if (at >= earliest) return at;
        return earliest - now > spec.queue ? null : earliest;
    }

    function start<K extends SfxName>(name: K, params: SfxArgs<K>): boolean {
        const now = context.currentTime;
        const renewed = loops.renew[name]?.(now, ...params);
        if (renewed !== undefined) return renewed;
        const spec: SfxSpec = EVENTS[name];
        const at = startTime(name, spec, now);
        prune(now);
        if (at === null || !admit(name, spec, now)) {
            counters.dropped++;
            loops.block(name, now);
            return false;
        }
        lastStart.set(name, at);
        const voice = createVoice(name, spec, at);
        voices.add(voice);
        try {
            builds[name](voice, at, ...params);
        } catch (error) {
            for (const source of voice.sources) source.stop();
            release(voice);
            throw error;
        }
        counters.played++;
        return true;
    }

    /** Whether it is heard. */
    function play<K extends SfxName>(name: K, ...params: SfxArgs<K>): boolean {
        // The clock of a suspended context stands still: all the sounds asked meanwhile would start together on resume.
        if (disposed || context.state !== 'running') return false;
        try {
            return start(name, params);
        } catch (error) {
            rethrowLater(error);
            return false;
        }
    }

    function setBiome(id: string) {
        synth.root = rootOf(id);
    }

    /** Fades the sustained sounds, without the one of the wing that folds: pause, end of a run. */
    function hush() {
        loops.hushCarve(context.currentTime);
        loops.hushGlide(context.currentTime);
    }

    /** The board leaves the sand. */
    function hushCarve() {
        loops.hushCarve(context.currentTime);
    }

    function stats() {
        return {
            active: audible(context.currentTime).length,
            pending: voices.size,
            root: synth.root,
            gliding: loops.gliding(),
            carving: loops.carving(),
            ...counters,
        };
    }

    function dispose() {
        disposed = true;
        for (const voice of voices) {
            for (const source of voice.sources) {
                source.onended = null;
                source.stop();
            }
            release(voice);
        }
        bus.disconnect();
    }

    return { play, hush, hushCarve, setBiome, stats, dispose };
}
