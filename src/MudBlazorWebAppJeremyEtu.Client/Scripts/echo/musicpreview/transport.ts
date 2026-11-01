import { layerWeights } from '../MusicScores.ts';
import { dropBed, syncBed } from './ambience.ts';
import { createGraphNow } from './graph.ts';
import { scheduleStep } from './schedule.ts';
import { audible, clearTimer, scoreOf, seconds, target } from './session.ts';
import type { PreviewSession } from './session.ts';
import { flushRetired, releaseVoice, register, silence } from './voices.ts';
import { required } from '../../shared/required.ts';

const LOOKAHEAD = 0.15;
const START_DELAY = 0.065;

export function snapLevels(s: PreviewSession) {
    s.committed = target(s);
    const weights = layerWeights(s.committed);
    for (let index = 1; index < 4; index++) s.levels[index] = required(weights[index], 'weights[index]');
}

// Layers commit on the beat and glide over about a bar: a rise is a crescendo, a fall a decrescendo.
function advanceLevels(s: PreviewSession, step: number) {
    if (step % s.score.stepsPerBeat === 0) s.committed = target(s);
    const weights = layerWeights(s.committed);
    for (let index = 1; index < 4; index++) {
        const weight = required(weights[index], 'weights[index]');
        const level = required(s.levels[index], 's.levels[index]');
        const rising = weight > level;
        s.levels[index] = level + (weight - level) * (1 - Math.exp(-s.score.stepSeconds / (rising ? 1.1 : 2)));
    }
}

function fail(s: PreviewSession, error: unknown) {
    if (s.failed) return;
    s.failed = true;
    s.playing = false;
    clearTimer(s);
    hush(s);
    if (!s.disposed) s.onError(error);
}

export function schedule(s: PreviewSession) {
    if (!s.playing || s.disposed || !s.graph || s.context?.state !== 'running') return;
    const context = s.context;
    const graph = s.graph;
    const stepSeconds = s.score.stepSeconds;
    // Do not dump missed notes after a suspended tab or slow frame.
    s.nextStep = Math.max(s.nextStep, Math.ceil(seconds(s) / stepSeconds - 0.000001));
    let scheduled = 0;
    try {
        while (s.anchor + s.nextStep * stepSeconds - s.offset < context.currentTime + LOOKAHEAD && scheduled < 12) {
            const at = s.anchor + s.nextStep * stepSeconds - s.offset;
            advanceLevels(s, s.nextStep);
            const music = audible(s, 'music');
            scheduleStep(graph.kit, s.score, s.nextStep, at, s.levels, {
                resume: s.needsPad,
                sink: (voice, priority, kind) => register(s, voice, priority, kind),
                now: context.currentTime,
                music,
            });
            s.needsPad = !music;
            s.nextStep++;
            scheduled++;
        }
    } catch (error) {
        fail(s, error);
    }
}

export function hush(s: PreviewSession) {
    if (s.context && s.graph) {
        const now = s.context.currentTime;
        try {
            s.graph.gate.gain.cancelScheduledValues(now);
            s.graph.gate.gain.setTargetAtTime(0, now, 0.012);
        } catch {
            /* The context is closing. */
        }
    }
    silence(s, 0.04);
    dropBed(s, 0.04);
    if (s.pauseTimer !== null) clearTimeout(s.pauseTimer);
    // Let the gate fade out, then free every node and let the device rest.
    s.pauseTimer = setTimeout(() => {
        s.pauseTimer = null;
        if (s.disposed) return;
        flushRetired(s);
        if (!s.playing)
            s.context?.suspend().catch((error) => {
                if (!s.disposed) s.onError(error);
            });
    }, 90);
}

function createAudioContext(s: PreviewSession): AudioContext {
    const scope = globalThis as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
    };
    const Constructor = scope.AudioContext ?? scope.webkitAudioContext;
    if (s.contextFactory) return s.contextFactory();
    if (Constructor) return new Constructor();
    throw new Error('Web Audio indisponible sur ce navigateur.');
}

export async function begin(s: PreviewSession, generation: number): Promise<boolean> {
    if (s.disposed) return false;
    try {
        if (!s.context) {
            s.context = createAudioContext(s);
            createGraphNow(s, s.context);
        }
        const context = s.context;
        await context.resume();
        if (s.disposed || generation !== s.playGeneration) return false;
        const bus = s.graph;
        if (!bus) return false;
        if (!s.paused) {
            s.offset = 0;
            s.nextStep = 0;
            snapLevels(s);
        }
        s.anchor = context.currentTime + START_DELAY;
        s.playing = true;
        s.paused = false;
        s.failed = false;
        s.needsPad = true;
        const now = context.currentTime;
        bus.gate.gain.cancelScheduledValues(now);
        bus.gate.gain.setValueAtTime(0, now);
        bus.gate.gain.setTargetAtTime(1, s.anchor - 0.01, 0.012);
        bus.kit.setTempo(s.score.bpm, now);
        syncBed(s);
        clearTimer(s);
        s.timer = setInterval(() => schedule(s), 25);
        schedule(s);
        return true;
    } catch (error) {
        if (s.disposed || generation !== s.playGeneration) return false;
        s.playing = false;
        clearTimer(s);
        silence(s, 0);
        flushRetired(s);
        if (!s.disposed && generation === s.playGeneration) s.onError(error);
        return false;
    }
}

export function pause(s: PreviewSession) {
    if (!s.playing) return;
    s.offset = seconds(s);
    s.nextStep = Math.ceil(s.offset / s.score.stepSeconds - 0.000001);
    s.playing = false;
    s.paused = true;
    clearTimer(s);
    hush(s);
}

export function stop(s: PreviewSession) {
    s.playGeneration++;
    s.pending = null;
    pause(s);
    s.paused = false;
    s.offset = 0;
    s.nextStep = 0;
}

// A new composition or mood starts from its own beginning, with the old voices fading out.
export function reselect(s: PreviewSession) {
    s.score = scoreOf(s.selected, s.mood);
    silence(s, 0.08);
    s.offset = 0;
    s.nextStep = 0;
    s.needsPad = true;
    s.anchor = s.context ? s.context.currentTime + START_DELAY : 0;
    if (s.context && s.graph) s.graph.kit.setTempo(s.score.bpm, s.context.currentTime);
    if (s.playing) {
        snapLevels(s);
        syncBed(s);
        schedule(s);
    }
}

// Jump the transport to a position (a checkpoint) without restarting the phrase from zero.
export function seek(s: PreviewSession, next: number) {
    const to = Number.isFinite(next) ? Math.max(0, next) : 0;
    silence(s, 0.05);
    s.offset = to;
    s.nextStep = Math.ceil(to / s.score.stepSeconds - 0.000001);
    s.needsPad = true;
    if (s.playing && s.context) {
        s.anchor = s.context.currentTime + START_DELAY;
        schedule(s);
    }
}

export async function dispose(s: PreviewSession) {
    if (s.disposed) return;
    s.disposed = true;
    s.playGeneration++;
    s.playing = false;
    clearTimer(s);
    if (s.pauseTimer !== null) clearTimeout(s.pauseTimer);
    s.pauseTimer = null;
    for (const voice of [...s.voices, ...s.retired]) releaseVoice(s, voice);
    if (s.bed) {
        releaseVoice(s, s.bed);
        s.bed = null;
    }
    if (s.graph) {
        s.graph.kit.dispose();
        for (const node of [
            s.graph.master,
            s.graph.music,
            s.graph.effects,
            s.graph.ambient,
            s.graph.gate,
            s.graph.limiter,
        ])
            node.disconnect();
    }
    s.graph = null;
    if (s.context && s.context.state !== 'closed') {
        try {
            await s.context.close();
        } catch {
            /* Navigating away must remain safe. */
        }
    }
}
