import type { BuildFn, CarveTargets, SfxInput, SfxSynth, Voice } from './SfxTypes.ts';
import { SILENT, clamp, finite, liftOf } from './SfxMath.ts';
import type { SfxPrimitives } from './SfxPrimitives.ts';

// Glide loop lease: without a renewal the loop starts fading GLIDE_LEASE s after
// the last one and stops about GLIDE_FADE * 5 s later. Renewals are throttled to
// one per GLIDE_UPDATE s unless lift moves by more than GLIDE_LIFT_STEP.
export const GLIDE_LEASE = 0.5;
const GLIDE_FADE = 0.1;
const GLIDE_UPDATE = 0.1;
const GLIDE_LIFT_STEP = 0.06;
// A glideLoop that arrives right after glideClose (same frame) does not reopen.
const GLIDE_CLOSE_GUARD = 0.12;

// Board carve (Flow V4): a managed loop like the wing. Renewed at most every
// CARVE_UPDATE s (sooner when pumping toggles), faded CARVE_LEASE s after the
// last renewal. carveTargets maps speed (u/s, 5..52 incl. Flow) and pumping to
// the loop's filters, gains, grain rate and playback rate: every target rises
// with speed; pumping (the dive) is lower, heavier and grittier.
export const CARVE_LEASE = 0.4;
const CARVE_FADE = 0.06;
const CARVE_UPDATE = 0.1;
const CARVE_SPEED_STEP = 1.5;
export const CARVE_SPEED = Object.freeze({ min: 5, max: 52 });
export function carveTargets(speed: unknown, pump: unknown, out: CarveTargets = {} as CarveTargets): CarveTargets {
    const s = clamp((finite(speed, CARVE_SPEED.min) - CARVE_SPEED.min) / (CARVE_SPEED.max - CARVE_SPEED.min), 0, 1);
    const p = pump ? 1 : 0;
    out.speed = s;
    out.band = (240 + s * 950) * (1 - p * 0.22);
    out.body = (0.012 + s * 0.05) * (1 + p * 0.55);
    out.high = 1900 + s * 2600;
    out.grit = (0.003 + s * 0.016) * (1 + p * 0.9);
    out.grain = 5 + s * 19 + p * 4;
    out.rate = 0.75 + s * 0.5;
    return out;
}

export const pumpOf = (params: SfxInput): 0 | 1 =>
    params &&
    typeof params === 'object' &&
    (params.pump === true || (typeof params.pump === 'number' && params.pump > 0.5))
        ? 1
        : 0;
export const speedOf = (params: SfxInput) =>
    finite(params && typeof params === 'object' ? params.speed : params, CARVE_SPEED.min);

type LiveCarve = {
    voice: Voice;
    band: BiquadFilterNode;
    body: GainNode;
    grit: GainNode;
    depth: GainNode;
    lfo: OscillatorNode;
    low: AudioBufferSourceNode;
    high: BiquadFilterNode;
};

export function createLoops(synth: SfxSynth, p: SfxPrimitives) {
    const { context, rand, spread, noise } = synth;
    const { track } = p;

    // Live glide loop (null fields when no loop is open).
    const glide: {
        voice: Voice | null;
        band: BiquadFilterNode | null;
        body: GainNode | null;
        air: GainNode | null;
        lift: number;
        updated: number;
        phase: number;
        blockedUntil: number;
    } = {
        voice: null,
        band: null,
        body: null,
        air: null,
        lift: 0.5,
        updated: -Infinity,
        phase: 0,
        blockedUntil: -Infinity,
    };
    // Live board carve loop (Flow V4), same lease model as the glide.
    const carve: {
        voice: Voice | null;
        band: BiquadFilterNode | null;
        body: GainNode | null;
        grit: GainNode | null;
        depth: GainNode | null;
        lfo: OscillatorNode | null;
        low: AudioBufferSourceNode | null;
        high: BiquadFilterNode | null;
        speed: number;
        pump: number;
        updated: number;
        blockedUntil: number;
        targets: CarveTargets;
    } = {
        voice: null,
        band: null,
        body: null,
        grit: null,
        depth: null,
        lfo: null,
        low: null,
        high: null,
        speed: 0,
        pump: 0,
        updated: -Infinity,
        blockedUntil: -Infinity,
        targets: { speed: 0, band: 0, body: 0, high: 0, grit: 0, grain: 0, rate: 0 },
    };

    // Glide loop targets (lift 0..1) and lease renewal. `first` is the build
    // call, whose initial automation must not be cancelled.
    function applyGlide(now: number, lift: number, first: boolean) {
        const { voice, band, body: bodyNode, air: airNode } = glide;
        if (!voice || !band || !bodyNode || !airNode) return;
        glide.phase += clamp(now - glide.updated, 0, 0.3) * 1.3;
        glide.updated = now;
        glide.lift = lift;
        // Slow wander of the air band so a long glide never sounds like a loop.
        const wander = 1 + Math.sin(glide.phase) * 0.12 + spread(0.03);
        band.frequency.setTargetAtTime((380 + lift * 1150) * wander, now, 0.2);
        const end = now + GLIDE_LEASE;
        const body = bodyNode.gain;
        const air = airNode.gain;
        if (!first) {
            body.cancelScheduledValues(now);
            air.cancelScheduledValues(now);
        }
        body.setTargetAtTime(0.06 + lift * 0.07, now, first ? 0.12 : 0.2);
        air.setTargetAtTime(0.006 + lift * 0.028, now, first ? 0.2 : 0.3);
        body.setTargetAtTime(SILENT, end, GLIDE_FADE);
        air.setTargetAtTime(SILENT, end, GLIDE_FADE);
        // Per spec a later stop() replaces an earlier one that has not fired yet.
        const stopAt = end + GLIDE_FADE * 5;
        for (let index = 0; index < voice.sources.length; index++) voice.sources[index].stop(stopAt);
        voice.end = stopAt;
    }

    function clearGlide() {
        glide.voice = null;
        glide.band = null;
        glide.body = null;
        glide.air = null;
    }

    // Fast path for the repeated glideLoop call: 1 = renewed, 0 = ignored,
    // -1 = no live loop, so the caller starts one through the normal voice path.
    function renewGlide(params: SfxInput, now: number): -1 | 0 | 1 {
        const voice = glide.voice;
        if (voice && (voice.done || voice.stolen)) clearGlide();
        if (!glide.voice) return now < glide.blockedUntil ? 0 : -1;
        const lift = liftOf(params);
        if (now - glide.updated < GLIDE_UPDATE && Math.abs(lift - glide.lift) < GLIDE_LIFT_STEP) return 1;
        applyGlide(now, lift, false);
        return 1;
    }

    function closeGlide(now: number) {
        glide.blockedUntil = now + GLIDE_CLOSE_GUARD;
        const voice = glide.voice;
        if (!voice) return;
        if (!voice.done && !voice.stolen && glide.body && glide.air) {
            const stopAt = now + 0.45;
            try {
                for (const param of [glide.body.gain, glide.air.gain]) {
                    param.cancelScheduledValues(now);
                    param.setTargetAtTime(SILENT, now, 0.07);
                }
                for (const source of voice.sources) source.stop(stopAt);
                voice.end = stopAt;
            } catch {
                /* Already stopping. */
            }
        }
        clearGlide();
    }

    function liveCarve(): LiveCarve | null {
        const { voice, band, body, grit, depth, lfo, low, high } = carve;
        if (!voice || !band || !body || !grit || !depth || !lfo || !low || !high) return null;
        return { voice, band, body, grit, depth, lfo, low, high };
    }

    function retargetCarve(live: LiveCarve, t: CarveTargets, now: number, first: boolean) {
        const { band, body, grit, depth, lfo, low, high } = live;
        const glideTau = first ? 0.05 : 0.12;
        band.frequency.setTargetAtTime(t.band * (1 + spread(0.04)), now, glideTau);
        high.frequency.setTargetAtTime(t.high, now, glideTau);
        lfo.frequency.setTargetAtTime(t.grain, now, glideTau);
        if (low.playbackRate) low.playbackRate.setTargetAtTime(t.rate, now, 0.2);
        if (!first) {
            body.gain.cancelScheduledValues(now);
            grit.gain.cancelScheduledValues(now);
            depth.gain.cancelScheduledValues(now);
        }
        body.gain.setTargetAtTime(t.body, now, first ? 0.04 : 0.1);
        grit.gain.setTargetAtTime(t.grit, now, first ? 0.04 : 0.1);
        // Grain: the LFO swings the grit gain by about half its level.
        depth.gain.setTargetAtTime(t.grit * 0.55, now, first ? 0.04 : 0.1);
    }

    function leaseCarve(live: LiveCarve, now: number) {
        const { voice, body, grit, depth } = live;
        const end = now + CARVE_LEASE;
        body.gain.setTargetAtTime(SILENT, end, CARVE_FADE);
        grit.gain.setTargetAtTime(SILENT, end, CARVE_FADE);
        depth.gain.setTargetAtTime(0, end, CARVE_FADE);
        const stopAt = end + CARVE_FADE * 6;
        for (let index = 0; index < voice.sources.length; index++) voice.sources[index].stop(stopAt);
        voice.end = stopAt;
    }

    // Retarget the live carve and extend its lease. `first`: the build call.
    function applyCarve(now: number, speed: number, pump: number, first: boolean) {
        const live = liveCarve();
        if (!live) return;
        const t = carveTargets(speed, pump, carve.targets);
        carve.updated = now;
        carve.speed = speed;
        carve.pump = pump;
        retargetCarve(live, t, now, first);
        leaseCarve(live, now);
    }

    function clearCarve() {
        carve.voice = carve.band = carve.body = carve.grit = carve.depth = carve.lfo = carve.low = carve.high = null;
    }

    // 1 = renewed, 0 = ignored, -1 = no live carve (build through the voice path).
    function renewCarve(params: SfxInput, now: number): -1 | 0 | 1 {
        const voice = carve.voice;
        // A voice past its own stop time is finishing: never re-stop a stopped source.
        if (voice && (voice.done || voice.stolen || now >= voice.end - CARVE_FADE)) clearCarve();
        if (!carve.voice) return now < carve.blockedUntil ? 0 : -1;
        const speed = speedOf(params);
        const pump = pumpOf(params);
        if (
            now - carve.updated < CARVE_UPDATE &&
            pump === carve.pump &&
            Math.abs(speed - carve.speed) < CARVE_SPEED_STEP
        )
            return 1;
        applyCarve(now, speed, pump, false);
        return 1;
    }

    // Quiet fade of the carve (take-off, rail, wipeout, pause). Cheap no-op without one.
    function hushCarve(now: number, tau: number = 0.03) {
        const voice = carve.voice;
        if (!voice) return;
        if (!voice.done && !voice.stolen && now < voice.end && carve.body && carve.grit && carve.depth) {
            try {
                for (const param of [carve.body.gain, carve.grit.gain, carve.depth.gain]) {
                    param.cancelScheduledValues(now);
                    param.setTargetAtTime(param === carve.depth.gain ? 0 : SILENT, now, tau);
                }
                const stopAt = now + tau * 8;
                for (const source of voice.sources) source.stop(stopAt);
                voice.end = stopAt;
            } catch {
                /* Already stopping. */
            }
        }
        clearCarve();
    }

    function hushGlide(now: number) {
        const voice = glide.voice;
        if (!voice) return;
        if (!voice.done && !voice.stolen && glide.body && glide.air) {
            try {
                for (const param of [glide.body.gain, glide.air.gain]) {
                    param.cancelScheduledValues(now);
                    param.setTargetAtTime(SILENT, now, 0.08);
                }
                for (const source of voice.sources) source.stop(now + 0.5);
                voice.end = now + 0.5;
            } catch {
                /* Already stopping. */
            }
        }
        clearGlide();
    }

    function renew(name: string, params: SfxInput, now: number): -1 | 0 | 1 {
        if (name === 'glideLoop') return renewGlide(params, now);
        if (name === 'carve') return renewCarve(params, now);
        return -1;
    }

    function block(name: string, now: number) {
        if (name === 'glideLoop') glide.blockedUntil = now + 0.25;
        else if (name === 'carve') carve.blockedUntil = now + 0.25;
    }

    function forget(voice: Voice) {
        if (voice === glide.voice) clearGlide();
        if (voice === carve.voice) clearCarve();
    }

    function clear() {
        clearGlide();
        clearCarve();
    }

    const builds: Record<string, BuildFn> = {
        // Sustained airy wind in the sail: two noise layers at different
        // playback rates (their loop periods never line up), with no tonal content
        // so it cannot clash with the score. The layers follow lift.
        glideLoop(voice, at, params) {
            const buffer = noise();
            const band = context.createBiquadFilter();
            const body = context.createGain();
            const high = context.createBiquadFilter();
            const air = context.createGain();
            const low = context.createBufferSource();
            const hushSource = context.createBufferSource();
            band.type = 'bandpass';
            if (band.Q) band.Q.value = 0.8;
            band.frequency.setValueAtTime(380 + params.lift * 1150, at);
            high.type = 'highpass';
            high.frequency.value = 2400 * (1 + spread(0.1));
            if (high.Q) high.Q.value = 0.5;
            for (const gain of [body.gain, air.gain]) {
                gain.value = SILENT;
                gain.setValueAtTime(SILENT, at);
            }
            for (const [source, rate] of [
                [low, 0.86],
                [hushSource, 1.17],
            ] as [AudioBufferSourceNode, number][]) {
                source.buffer = buffer;
                source.loop = true;
                if (source.playbackRate) source.playbackRate.value = rate * (1 + spread(0.04));
            }
            low.connect(band);
            band.connect(body);
            body.connect(voice.out);
            hushSource.connect(high);
            high.connect(air);
            air.connect(voice.out);
            voice.nodes.push(band, body, high, air, low, hushSource);
            const stopAt = at + GLIDE_LEASE + GLIDE_FADE * 5;
            const duration = finite(buffer.duration, 1);
            track(voice, low, at, stopAt, rand() * duration * 0.9);
            track(voice, hushSource, at, stopAt, rand() * duration * 0.9);
            glide.voice = voice;
            glide.band = band;
            glide.body = body;
            glide.air = air;
            glide.updated = at;
            glide.phase = rand() * 6.28;
            applyGlide(at, params.lift, true);
        },

        // Board carving the sand: a band of noise whose pitch (band, playback
        // rate) follows speed, plus a high grit layer "grained" by a sub-audio
        // LFO whose rate also follows speed. Pumping digs in: lower, heavier,
        // grittier. No tonal content (the LFO only modulates a gain).
        carve(voice, at, params) {
            // The LFO first: if oscillators fail, nothing else is left unconnected.
            const lfo = context.createOscillator();
            const depth = context.createGain();
            voice.nodes.push(lfo, depth);
            const buffer = noise();
            const low = context.createBufferSource();
            const band = context.createBiquadFilter();
            const body = context.createGain();
            const grain = context.createBufferSource();
            const high = context.createBiquadFilter();
            const grit = context.createGain();
            band.type = 'bandpass';
            if (band.Q) band.Q.value = 1.1;
            high.type = 'highpass';
            if (high.Q) high.Q.value = 0.6;
            const t = carveTargets(params.speed, params.pump, carve.targets);
            band.frequency.setValueAtTime(t.band, at);
            high.frequency.setValueAtTime(t.high, at);
            lfo.type = 'sine';
            lfo.frequency.setValueAtTime(t.grain, at);
            for (const gain of [body.gain, grit.gain]) {
                gain.value = SILENT;
                gain.setValueAtTime(SILENT, at);
            }
            depth.gain.value = 0;
            depth.gain.setValueAtTime(0, at);
            for (const [source, rate] of [
                [low, t.rate],
                [grain, 1.21],
            ] as [AudioBufferSourceNode, number][]) {
                source.buffer = buffer;
                source.loop = true;
                if (source.playbackRate) source.playbackRate.value = rate * (1 + spread(0.04));
            }
            low.connect(band);
            band.connect(body);
            body.connect(voice.out);
            grain.connect(high);
            high.connect(grit);
            grit.connect(voice.out);
            lfo.connect(depth);
            depth.connect(grit.gain);
            voice.nodes.push(band, body, high, grit, low, grain);
            const stopAt = at + CARVE_LEASE + CARVE_FADE * 6;
            const duration = finite(buffer.duration, 1);
            track(voice, low, at, stopAt, rand() * duration * 0.9);
            track(voice, grain, at, stopAt, rand() * duration * 0.9);
            track(voice, lfo, at, stopAt);
            carve.voice = voice;
            carve.band = band;
            carve.body = body;
            carve.grit = grit;
            carve.depth = depth;
            carve.lfo = lfo;
            carve.low = low;
            carve.high = high;
            applyCarve(at, speedOf(params), pumpOf(params), true);
        },
    };

    return {
        builds,
        renew,
        block,
        forget,
        clear,
        closeGlide,
        hushGlide,
        hushCarve,
        hasGlide: () => glide.voice !== null,
        hasCarve: () => carve.voice !== null,
    };
}
