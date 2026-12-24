// The two sustained sounds: the wind in the open wing, and the board that carves the sand. A call renews a short lease
// instead of starting a sound again: the loop fades by itself when the calls stop.
import type { SfxName } from './tables.ts';
import type { CarveTargets, SfxArgs, SfxBuilds, SfxSynth, Voice } from './types.ts';
import { SILENT } from './math.ts';
import type { SfxPrimitives } from './primitives.ts';
import { clamp } from '../../shared/math.ts';

// Without a renewal, the glide starts to fade GLIDE_LEASE s after the last one, and stops about GLIDE_FADE * 5 s later.
// One renewal per GLIDE_UPDATE s is enough, unless the lift moves by more than GLIDE_LIFT_STEP.
export const GLIDE_LEASE = 0.5;
const GLIDE_FADE = 0.1;
const GLIDE_UPDATE = 0.1;
const GLIDE_LIFT_STEP = 0.06;
// A glide asked right after the wing has folded, in the same frame, does not open again.
const GLIDE_CLOSE_GUARD = 0.12;

// The carve: same lease. Its targets follow the speed (u/s, 5..52 with Flow); a dive is lower, heavier and grittier.
export const CARVE_LEASE = 0.4;
const CARVE_FADE = 0.06;
const CARVE_UPDATE = 0.1;
const CARVE_SPEED_STEP = 1.5;
export const CARVE_SPEED = Object.freeze({ min: 5, max: 52 });

// Refused because louder sounds took every voice: the loop tries again after this long, not on every frame.
const RETRY = 0.25;

const createTargets = (): CarveTargets => ({ band: 0, body: 0, high: 0, grit: 0, grain: 0, rate: 0 });

export function carveTargets(speed: number, pump: boolean, out: CarveTargets = createTargets()): CarveTargets {
    const s = clamp((speed - CARVE_SPEED.min) / (CARVE_SPEED.max - CARVE_SPEED.min), 0, 1);
    const p = pump ? 1 : 0;
    out.band = (240 + s * 950) * (1 - p * 0.22);
    out.body = (0.012 + s * 0.05) * (1 + p * 0.55);
    out.high = 1900 + s * 2600;
    out.grit = (0.003 + s * 0.016) * (1 + p * 0.9);
    out.grain = 5 + s * 19 + p * 4;
    out.rate = 0.75 + s * 0.5;
    return out;
}

interface LiveGlide {
    voice: Voice;
    band: BiquadFilterNode;
    body: GainNode;
    air: GainNode;
}
interface LiveCarve {
    voice: Voice;
    band: BiquadFilterNode;
    body: GainNode;
    grit: GainNode;
    depth: GainNode;
    lfo: OscillatorNode;
    low: AudioBufferSourceNode;
    high: BiquadFilterNode;
}

/** What a loop answers before a voice is built: already heard, refused for now, or nothing, and it must be built. */
type Renewals = { [K in SfxName]?: (now: number, ...params: SfxArgs<K>) => boolean | undefined };

function stopAt(voice: Voice, time: number) {
    // A later stop() replaces the one already asked.
    for (const source of voice.sources) source.stop(time);
    voice.end = time;
}

function silence(gains: readonly GainNode[], now: number, tau: number) {
    for (const { gain } of gains) {
        gain.cancelScheduledValues(now);
        gain.setTargetAtTime(SILENT, now, tau);
    }
}

export function createLoops(synth: SfxSynth, p: SfxPrimitives) {
    const { context, random, spread, noise } = synth;
    const { track } = p;

    const glide = { live: null as LiveGlide | null, lift: 0, updated: -Infinity, phase: 0, blockedUntil: -Infinity };
    const carve = {
        live: null as LiveCarve | null,
        speed: 0,
        pump: false,
        updated: -Infinity,
        blockedUntil: -Infinity,
        targets: createTargets(),
    };

    function loopedNoise(rate: number) {
        const source = context.createBufferSource();
        source.buffer = noise;
        source.loop = true;
        source.playbackRate.value = rate * (1 + spread(0.04));
        return source;
    }

    function silentGain(at: number) {
        const node = context.createGain();
        node.gain.value = SILENT;
        node.gain.setValueAtTime(SILENT, at);
        return node;
    }

    // `first`: the automation of a loop that has just been built must not be cancelled.
    function applyGlide({ voice, band, body, air }: LiveGlide, now: number, lift: number, first: boolean) {
        glide.phase += clamp(now - glide.updated, 0, 0.3) * 1.3;
        glide.updated = now;
        glide.lift = lift;
        // The band wanders slowly, so that a long glide never sounds like a loop.
        const wander = 1 + Math.sin(glide.phase) * 0.12 + spread(0.03);
        band.frequency.setTargetAtTime((380 + lift * 1150) * wander, now, 0.2);
        const end = now + GLIDE_LEASE;
        if (!first) for (const { gain } of [body, air]) gain.cancelScheduledValues(now);
        body.gain.setTargetAtTime(0.06 + lift * 0.07, now, first ? 0.12 : 0.2);
        air.gain.setTargetAtTime(0.006 + lift * 0.028, now, first ? 0.2 : 0.3);
        for (const { gain } of [body, air]) gain.setTargetAtTime(SILENT, end, GLIDE_FADE);
        stopAt(voice, end + GLIDE_FADE * 5);
    }

    function fadeGlide(now: number, tau: number, length: number) {
        const { live } = glide;
        if (!live) return;
        silence([live.body, live.air], now, tau);
        stopAt(live.voice, now + length);
        glide.live = null;
    }

    function applyCarve(live: LiveCarve, now: number, speed: number, pump: boolean, first: boolean) {
        const { voice, band, body, grit, depth, lfo, low, high } = live;
        const t = carveTargets(speed, pump, carve.targets);
        carve.updated = now;
        carve.speed = speed;
        carve.pump = pump;
        const glideTau = first ? 0.05 : 0.12;
        band.frequency.setTargetAtTime(t.band * (1 + spread(0.04)), now, glideTau);
        high.frequency.setTargetAtTime(t.high, now, glideTau);
        lfo.frequency.setTargetAtTime(t.grain, now, glideTau);
        low.playbackRate.setTargetAtTime(t.rate, now, 0.2);
        if (!first) for (const { gain } of [body, grit, depth]) gain.cancelScheduledValues(now);
        const rise = first ? 0.04 : 0.1;
        body.gain.setTargetAtTime(t.body, now, rise);
        grit.gain.setTargetAtTime(t.grit, now, rise);
        // Grain: the slow oscillator swings the grit by about half its level.
        depth.gain.setTargetAtTime(t.grit * 0.55, now, rise);
        const end = now + CARVE_LEASE;
        body.gain.setTargetAtTime(SILENT, end, CARVE_FADE);
        grit.gain.setTargetAtTime(SILENT, end, CARVE_FADE);
        depth.gain.setTargetAtTime(0, end, CARVE_FADE);
        stopAt(voice, end + CARVE_FADE * 6);
    }

    /** The board leaves the sand: take-off, rail, fall, pause. */
    function hushCarve(now: number) {
        const { live } = carve;
        if (!live) return;
        silence([live.body, live.grit, live.depth], now, 0.03);
        stopAt(live.voice, now + 0.24);
        carve.live = null;
    }

    const renew: Renewals = {
        glideLoop(now, { lift }) {
            if (!glide.live) return now < glide.blockedUntil ? false : undefined;
            const steady = now - glide.updated < GLIDE_UPDATE && Math.abs(lift - glide.lift) < GLIDE_LIFT_STEP;
            if (!steady) applyGlide(glide.live, now, lift, false);
            return true;
        },
        // The wing folds: its own sound follows.
        glideClose(now) {
            glide.blockedUntil = now + GLIDE_CLOSE_GUARD;
            fadeGlide(now, 0.07, 0.45);
            return undefined;
        },
        carve(now, { speed, pump }) {
            // Once its fade is over, a new loop takes over.
            if (carve.live && now >= carve.live.voice.end - CARVE_FADE) carve.live = null;
            if (!carve.live) return now < carve.blockedUntil ? false : undefined;
            const steady =
                now - carve.updated < CARVE_UPDATE &&
                pump === carve.pump &&
                Math.abs(speed - carve.speed) < CARVE_SPEED_STEP;
            if (!steady) applyCarve(carve.live, now, speed, pump, false);
            return true;
        },
    };

    function block(name: SfxName, now: number) {
        if (name === 'glideLoop') glide.blockedUntil = now + RETRY;
        else if (name === 'carve') carve.blockedUntil = now + RETRY;
    }

    /** The voice is over, or given to a louder sound. */
    function forget(voice: Voice) {
        if (voice === glide.live?.voice) glide.live = null;
        if (voice === carve.live?.voice) carve.live = null;
    }

    const builds = {
        // Two layers of noise at different speeds, whose loops never line up. No note: it cannot clash with the score.
        glideLoop(voice, at, { lift }) {
            const low = loopedNoise(0.86),
                hiss = loopedNoise(1.17);
            const band = context.createBiquadFilter();
            band.type = 'bandpass';
            band.Q.value = 0.8;
            band.frequency.setValueAtTime(380 + lift * 1150, at);
            const high = context.createBiquadFilter();
            high.type = 'highpass';
            high.frequency.value = 2400 * (1 + spread(0.1));
            high.Q.value = 0.5;
            const body = silentGain(at),
                air = silentGain(at);
            low.connect(band).connect(body).connect(voice.out);
            hiss.connect(high).connect(air).connect(voice.out);
            voice.nodes.push(band, body, high, air, low, hiss);
            const end = at + GLIDE_LEASE + GLIDE_FADE * 5;
            track(voice, low, at, end, random() * noise.duration * 0.9);
            track(voice, hiss, at, end, random() * noise.duration * 0.9);
            glide.live = { voice, band, body, air };
            glide.updated = at;
            glide.phase = random() * 6.28;
            applyGlide(glide.live, at, lift, true);
        },

        // A band of noise whose pitch follows the speed, and a grit chopped by an oscillator far too low to be heard.
        carve(voice, at, { speed, pump }) {
            const lfo = context.createOscillator();
            const depth = context.createGain();
            voice.nodes.push(lfo, depth);
            const t = carveTargets(speed, pump, carve.targets);
            const low = loopedNoise(t.rate),
                grain = loopedNoise(1.21);
            const band = context.createBiquadFilter();
            band.type = 'bandpass';
            band.Q.value = 1.1;
            band.frequency.setValueAtTime(t.band, at);
            const high = context.createBiquadFilter();
            high.type = 'highpass';
            high.Q.value = 0.6;
            high.frequency.setValueAtTime(t.high, at);
            lfo.type = 'sine';
            lfo.frequency.setValueAtTime(t.grain, at);
            const body = silentGain(at),
                grit = silentGain(at);
            depth.gain.value = 0;
            depth.gain.setValueAtTime(0, at);
            low.connect(band).connect(body).connect(voice.out);
            grain.connect(high).connect(grit).connect(voice.out);
            lfo.connect(depth);
            depth.connect(grit.gain);
            voice.nodes.push(band, body, high, grit, low, grain);
            const end = at + CARVE_LEASE + CARVE_FADE * 6;
            track(voice, low, at, end, random() * noise.duration * 0.9);
            track(voice, grain, at, end, random() * noise.duration * 0.9);
            track(voice, lfo, at, end);
            carve.live = { voice, band, body, grit, depth, lfo, low, high };
            applyCarve(carve.live, at, speed, pump, true);
        },
    } satisfies Partial<SfxBuilds>;

    return {
        builds,
        renew,
        block,
        forget,
        hushGlide: (now: number) => fadeGlide(now, 0.08, 0.5),
        hushCarve,
        gliding: () => glide.live !== null,
        carving: () => carve.live !== null,
    };
}
