import type { Engine } from './engine.ts';
import { resetIntensity } from './intensity.ts';
import { BUS_LEVEL } from './mix-bus.ts';
import { flowShape, stormShape } from './shapes.ts';
import { THEMES } from './themes.ts';
import { applyTone } from './mood.ts';
import type { PendingStep, Voice } from './types.ts';
import { required } from '../../shared/required.ts';

// Ramps of the mix: the buses, the sends and the feedback of the echo rise at the start, and fall at a pause or at
// the end, without a click.
function setMix(e: Engine, active: boolean) {
    const now = e.context.currentTime;
    e.duckDepth = 0;
    e.duckEnd = -Infinity;
    const { bus, wet, roomWet, feedback } = e.graph;
    const controls: [AudioParam, number][] = [
        [bus.gain, BUS_LEVEL],
        [wet.gain, 0.1],
        [roomWet.gain, e.shape.room],
    ];
    for (const [control, controlLevel] of controls) {
        control.cancelScheduledValues(now);
        control.setTargetAtTime(active ? controlLevel : 0, now, active ? 0.035 : 0.015);
    }
    // Don't carry an echo of the previous run into the resumed phrase.
    feedback.gain.cancelScheduledValues(now);
    feedback.gain.setTargetAtTime(active ? 0.17 : 0, now, 0.015);
}

export function start(e: Engine) {
    e.coda = false; // a new run cuts a still-ringing coda
    stop(e);
    e.running = true;
    e.step = 0;
    e.origin = 0;
    resetIntensity(e);
    flowShape(0, false, e.flowTarget);
    stormShape(0, 0, e.stormTarget);
    e.nextTime = e.context.currentTime + 0.05;
    e.wasMuted = false;
    setMix(e, true);
    applyTone(e, e.context.currentTime, 0.3);
}

// Brings the scheduler back to the first step that was not played.
function replayFrom(e: Engine, first: PendingStep) {
    e.step = first.step;
    e.nextTime = first.time;
    // Unsounded steps are replayed, so their intensity decisions are too.
    e.level = first.level;
    e.levelStep = first.levelStep;
    e.direction = first.direction;
    e.urgent = first.urgent;
    e.mixPulse = first.mixPulse;
    e.mixBright = first.mixBright;
    e.mixDrums = first.mixDrums;
    e.mixArp = first.mixArp;
    e.mixPad = first.mixPad;
    e.mixOstinato = first.mixOstinato;
    e.mixHeart = first.mixHeart;
    // ...and so are unsounded transition steps, including a queued switch.
    e.theme = first.theme;
    e.biomeId = first.biomeId;
    e.origin = first.origin;
    e.transition = first.transition;
}

// Strings/cello notes that have started (pads, the level-2 descant, and
// a strings lead such as 'arches-de-lune') continue from their elapsed
// point. A note starting exactly at `now` has not sounded: its step is
// still pending and will be replayed. It must not also be held, or its
// downbeat would play twice.
function isHoldable(voice: Voice, now: number) {
    const timbre = voice.continuation?.timbre;
    return (
        !voice.silenced &&
        (timbre === 'strings' || timbre === 'cello') &&
        voice.at < now &&
        voice.end !== undefined &&
        voice.end > now
    );
}

export function pause(e: Engine) {
    if (!e.running || e.paused) return;
    const now = e.context.currentTime;
    // The scheduler may have advanced past events which have not sounded.
    // Replay only those events; elapsed events remain part of the phrase.
    while (e.pending.length && required(e.pending[0], 'pending[0]').time < now) e.pending.shift();
    const first = e.pending[0];
    if (first) replayFrom(e, first);
    e.requestStep = Math.min(e.requestStep, e.step);
    e.remaining = Math.max(0, e.nextTime - now);
    e.pending.length = 0;
    e.heldVoices.length = 0;
    if (!e.wasMuted) {
        for (const voice of e.voices.live) {
            const { continuation } = voice;
            if (continuation && isHoldable(voice, now)) {
                e.heldVoices.push({ ...continuation, elapsed: now - voice.at });
            }
        }
    }
    e.paused = true;
    e.voices.silence();
    setMix(e, false);
}

export function resume(e: Engine) {
    if (!e.running || !e.paused) return;
    e.paused = false;
    e.nextTime = e.context.currentTime + e.remaining;
    setMix(e, true);
    e.voices.setMarking(e.coda);
    if (!e.wasMuted) {
        for (const voice of e.heldVoices) {
            e.voices.play(
                voice.note,
                e.context.currentTime,
                voice.length,
                voice.timbre,
                voice.volume,
                voice.pan,
                voice
            );
        }
    }
    e.voices.setMarking(false);
    e.heldVoices.length = 0;
}

export function stop(e: Engine) {
    // Right after resolve(), the coda (and the room/echo tail) rings out.
    const ringing = e.coda && e.codaEnd > e.context.currentTime;
    e.coda = false;
    e.running = false;
    e.paused = false;
    e.pending.length = 0;
    e.heldVoices.length = 0;
    e.voices.silence(ringing);
    if (!ringing) setMix(e, false);
    // A transition cut short by the end of a run still arrives: the next
    // start() plays the destination from its first bar.
    e.biomeId = e.wanted.id;
    e.theme = required(THEMES[e.biomeId], 'THEMES[biomeId]');
    e.transition = null;
    e.origin = 0;
    e.cueThin = 0;
    e.cueTempo = e.theme.tempo;
}

export function dispose(e: Engine) {
    e.coda = false;
    stop(e);
    e.samples.dispose();
    // onended owns disconnection, including shared synth filters and panners.
    e.graph.dispose();
}
