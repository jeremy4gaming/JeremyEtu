// Procedural event sound effects for Horizons (/journey).
// Web Audio synthesis only: no samples, no external or third-party material.
// Every sound is built on demand from oscillators and one cached in-memory noise
// buffer, played once through the caller's SFX bus, then fully disconnected.
// There is no per-frame work: nothing runs between play() calls.
// The one sustained sound, the wing glide loop, is a managed internal voice.
// Each play('glideLoop', { lift }) renews a short lease, so the loop fades out by
// itself if the calls stop (pause, missed glideClose). Renewals are throttled
// and allocate nothing.

import type {
    BuildFn,
    BuildParams,
    SfxInput,
    SfxOptions,
    SfxParams,
    SfxSpec,
    SfxSynth,
    Voice,
} from './sfx/SfxTypes.ts';
import { BIOME_ROOTS, EVENTS, PICKUP_CHAIN_WINDOW } from './sfx/SfxTables.ts';
import { clamp, finite, liftOf, pickupStep } from './sfx/SfxMath.ts';
import { createPrimitives } from './sfx/SfxPrimitives.ts';
import { createLoops, pumpOf, speedOf } from './sfx/SfxLoops.ts';
import { createRideBuilds } from './sfx/SfxRideBuilds.ts';
import { createWingBuilds } from './sfx/SfxWingBuilds.ts';
import { createFlowBuilds } from './sfx/SfxFlowBuilds.ts';
import { createRareBuilds } from './sfx/SfxRareBuilds.ts';
import { required } from '../shared/required.ts';

export type {
    BuildFn,
    BuildParams,
    CarveTargets,
    RareFn,
    RareKind,
    SfxInput,
    SfxOptions,
    SfxParams,
    SfxSpec,
    Voice,
} from './sfx/SfxTypes.ts';
export {
    BIOME_ROOTS,
    PICKUP_LADDER,
    PICKUP_CHAIN_WINDOW,
    RARE_EVENT_KINDS,
    SFX_EVENTS,
    SPIN_STEPS,
    rareEventKind,
} from './sfx/SfxTables.ts';
export { pickupStep } from './sfx/SfxMath.ts';
export { CARVE_LEASE, CARVE_SPEED, GLIDE_LEASE, carveTargets } from './sfx/SfxLoops.ts';

const DEFAULT_MAX_VOICES = 10;
const NO_PARAMS: Readonly<SfxParams> = Object.freeze({});

export function createSfx(
    context: BaseAudioContext,
    destination: AudioNode,
    random: () => number = Math.random,
    options: SfxOptions = {}
) {
    const maxVoices = Math.max(1, Math.floor(finite(options.maxVoices, DEFAULT_MAX_VOICES)));
    let disposed = false;
    let bus: GainNode | null = null;
    let noiseBuffer: AudioBuffer | null = null;
    const voices: Set<Voice> = new Set();
    const lastStart: Map<string, number> = new Map();
    const chain = { index: -1, time: -Infinity };
    const grind = { index: -1 };
    const counters = { played: 0, dropped: 0, stolen: 0 };
    try {
        bus = context.createGain();
        bus.gain.value = clamp(finite(options.level, 1), 0, 2);
        bus.connect(destination);
    } catch {
        disposed = true;
    }

    const rand = () => {
        const value = Number(random());
        return Number.isFinite(value) ? clamp(value, 0, 1) : 0.5;
    };
    const spread = (amount: number) => (rand() * 2 - 1) * amount;
    const cents = (amount: number) => 2 ** (spread(amount) / 1200);

    // One shared buffer for every noisy sound. Filled with a fixed LCG so it
    // never consumes the injected variation random (keeps plays deterministic).
    function noise(): AudioBuffer {
        if (noiseBuffer) return noiseBuffer;
        const length = Math.max(1, Math.floor(finite(context.sampleRate, 44100) * 1.5));
        noiseBuffer = context.createBuffer(1, length, finite(context.sampleRate, 44100));
        const data = noiseBuffer.getChannelData(0);
        let seed = 0x2f6b1d;
        for (let index = 0; index < data.length; index++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            data[index] = seed / 2147483648 - 1;
        }
        return noiseBuffer;
    }

    // Build the buffer now (inside the Start gesture, with the wind buffer)
    // rather than on the first landing mid-run (~1.6 ms at 48 kHz).
    if (!disposed) {
        try {
            noise();
        } catch {
            noiseBuffer = null;
        }
    }

    const synth: SfxSynth = {
        context,
        root: finite(options.root, required(BIOME_ROOTS['aube-des-dunes'], "BIOME_ROOTS['aube-des-dunes']")),
        rand,
        spread,
        cents,
        noise,
        release,
    };
    const prims = createPrimitives(synth);
    const loops = createLoops(synth, prims);
    const BUILD: Record<string, BuildFn> = {
        ...createRideBuilds(synth, prims),
        ...createWingBuilds(synth, prims),
        ...createFlowBuilds(synth, prims),
        ...createRareBuilds(synth, prims),
        ...loops.builds,
    };

    function createVoice(name: string, spec: SfxSpec, at: number): Voice {
        const destinationBus = bus;
        if (!destinationBus) throw new Error('Sfx bus unavailable');
        const out = context.createGain();
        out.gain.value = spec.level * (1 + spread(0.08));
        const voice: Voice = {
            name,
            priority: spec.priority,
            start: at,
            end: at,
            out,
            nodes: [out],
            sources: [],
            live: 0,
            done: false,
            stolen: false,
        };
        if (typeof context.createStereoPanner === 'function') {
            const panner = context.createStereoPanner();
            panner.pan.value = spread(0.18);
            out.connect(panner);
            panner.connect(destinationBus);
            voice.nodes.push(panner);
        } else {
            out.connect(destinationBus);
        }
        return voice;
    }

    function release(voice: Voice) {
        if (voice.done) return;
        voice.done = true;
        voices.delete(voice);
        loops.forget(voice);
        for (const node of voice.nodes) {
            try {
                node.disconnect();
            } catch {
                /* Already disconnected. */
            }
        }
        voice.nodes.length = 0;
        voice.sources.length = 0;
    }

    function steal(voice: Voice, now: number) {
        voice.stolen = true;
        counters.stolen++;
        const stopAt = now + 0.05;
        try {
            voice.out.gain.cancelScheduledValues(now);
            voice.out.gain.setTargetAtTime(0, now, 0.012);
        } catch {
            /* The voice may already be silent. */
        }
        for (const source of voice.sources) {
            try {
                source.stop(stopAt);
            } catch {
                /* Already stopped. */
            }
        }
        voice.end = Math.min(voice.end, stopAt);
    }

    const audible = (now: number) => [...voices].filter((voice) => !voice.stolen && voice.end > now);

    // Fallback for voices whose onended never arrived (context suspended mid-tail).
    function prune(now: number) {
        for (const voice of voices) if (voice.end + 0.5 < now) release(voice);
    }

    function admit(name: string, spec: SfxSpec, now: number) {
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

    function nextChain(params: SfxParams, now: number) {
        const chainIndex = finite(params.chainIndex, NaN);
        const explicit = Number.isFinite(chainIndex);
        chain.index = explicit
            ? Math.max(0, Math.floor(chainIndex))
            : now - chain.time > PICKUP_CHAIN_WINDOW
              ? 0
              : chain.index + 1;
        chain.time = now;
        return pickupStep(chain.index);
    }

    // Joint number (explicit `index` or the next after grindStart) and ladder
    // step (explicit `noteIndex`, else the joint number).
    function nextJoint(params: SfxParams) {
        const index = finite(params.index, NaN);
        grind.index = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : grind.index + 1;
        const noteIndex = finite(params.noteIndex, NaN);
        return pickupStep(Number.isFinite(noteIndex) ? noteIndex : grind.index);
    }

    function readClock(): number | null {
        // Suspended/interrupted clocks do not advance: never queue a burst
        // that would fire all at once on resume. Closed contexts cannot play.
        if (context.state !== undefined && context.state !== 'running') return null;
        const now = context.currentTime;
        return Number.isFinite(now) ? now : null;
    }

    function safeNow(): number {
        try {
            return finite(context.currentTime, 0);
        } catch {
            return 0;
        }
    }

    function sequenceStep(name: string, input: SfxParams, now: number): number {
        if (name === 'pickup') return nextChain(input, now);
        if (name === 'grindJoint') return nextJoint(input);
        if (name === 'grindStart') grind.index = -1;
        return 0;
    }

    // Rate limit before anything allocates, so per-frame spam is cheap.
    function startTime(name: string, spec: SfxSpec, now: number): number | null {
        let at = now + 0.004 + rand() * 0.006;
        const previous = lastStart.get(name);
        if (previous !== undefined && at < previous + spec.gap) {
            const deferred = previous + spec.gap;
            if (deferred - now > spec.queue) return null;
            at = deferred;
        }
        return at;
    }

    function runBuild(name: string, spec: SfxSpec, at: number, values: BuildParams) {
        const voice = createVoice(name, spec, at);
        voices.add(voice);
        try {
            required(BUILD[name], `build '${name}'`)(voice, at, values);
        } catch (error) {
            for (const source of voice.sources) {
                try {
                    source.stop();
                } catch {
                    /* Not started. */
                }
            }
            release(voice);
            throw error;
        }
        if (voice.live === 0) release(voice);
    }

    function trigger(name: string, spec: SfxSpec, params?: SfxInput): boolean {
        const now = readClock();
        if (now === null) return false;
        if (name === 'glideClose') loops.closeGlide(now);
        const renewed = loops.renew(name, params, now);
        if (renewed >= 0) return renewed === 1;
        const input = params && typeof params === 'object' ? params : NO_PARAMS;
        const step = sequenceStep(name, input, now);
        const at = startTime(name, spec, now);
        if (at === null) {
            counters.dropped++;
            return false;
        }
        prune(now);
        if (!admit(name, spec, now)) {
            counters.dropped++;
            // Do not retry the cap check every frame while the loop cannot fit.
            loops.block(name, now);
            return false;
        }
        lastStart.set(name, at);
        const values: BuildParams = { ...input, step, index: grind.index, lift: liftOf(params) };
        if (name === 'carve') {
            values.speed = speedOf(params);
            values.pump = pumpOf(params);
        }
        runBuild(name, spec, at, values);
        counters.played++;
        // Flow V4: a perfect crest release adds its own cue to the jump.
        if (name === 'jump' && input.perfect === true) play('perfect', input);
        return true;
    }

    function play(name: string, params?: SfxInput): boolean {
        if (disposed || !Object.hasOwn(EVENTS, name)) return false;
        try {
            return trigger(name, required(EVENTS[name], `event '${name}'`), params);
        } catch {
            counters.dropped++;
            return false;
        }
    }

    function setBiome(id: string) {
        if (Object.hasOwn(BIOME_ROOTS, id)) synth.root = required(BIOME_ROOTS[id], `biome root '${id}'`);
    }

    function setKey(midi: number) {
        if (Number.isFinite(midi)) synth.root = clamp(Math.round(midi), 40, 84);
    }

    // Quiet fade of the managed loops without their cues (pause, end of run,
    // menus): no name = every loop; 'carve' or 'glideLoop' = that one only
    // (take-off / rail / wipeout hush the carve). Cheap no-op when none is open.
    function hush(name?: string) {
        if (disposed) return;
        if (name !== 'glideLoop' && loops.hasCarve()) loops.hushCarve(safeNow());
        if (name !== 'carve' && loops.hasGlide()) loops.hushGlide(safeNow());
    }

    function stats() {
        const now = finite(context.currentTime, 0);
        return {
            active: disposed ? 0 : audible(now).length,
            pending: voices.size,
            maxVoices,
            root: synth.root,
            gliding: !disposed && loops.hasGlide(),
            carving: !disposed && loops.hasCarve(),
            ...counters,
        };
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        loops.clear();
        for (const voice of [...voices]) {
            for (const source of voice.sources) {
                try {
                    source.onended = null;
                    source.stop();
                } catch {
                    /* Already stopped. */
                }
            }
            release(voice);
        }
        lastStart.clear();
        noiseBuffer = null;
        try {
            bus?.disconnect();
        } catch {
            /* Already disconnected. */
        }
        bus = null;
    }

    return { play, hush, setBiome, setKey, stats, dispose };
}
