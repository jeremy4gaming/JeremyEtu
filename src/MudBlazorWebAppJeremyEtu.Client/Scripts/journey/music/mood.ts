import type { Engine } from './engine.ts';
import { FLOW_LEVELS, clamp01, flowShape, moodShape, stormShape, TONE_OPEN } from './shapes.ts';
import type { MoodOptions } from './types.ts';

// The tone low-pass follows the darker of the weather mood and the storm.
export function applyTone(e: Engine, now: number, tau: number) {
    const target = Math.min(TONE_OPEN, e.shape.tone, e.stormTarget.tone);
    if (e.graph.hasTone() || target < TONE_OPEN) e.graph.tone().frequency.setTargetAtTime(target, now, tau);
}

// Weather-linked mood (R3, living-world § 2). Values are clamped to 0-1;
// 0.5/0.5 is neutral (the arrangement is unchanged). Cheap and idempotent:
// safe every frame. See moodShape for what each axis does. Note volumes
// follow from the next scheduled step; the tone low-pass and the room
// glide slowly (about a second), never while paused or stopped.
export function setMood(e: Engine, { brightness = e.mood.brightness, density = e.mood.density }: MoodOptions = {}) {
    const nextBrightness = Number.isFinite(brightness) ? clamp01(brightness) : e.mood.brightness;
    const nextDensity = Number.isFinite(density) ? clamp01(density) : e.mood.density;
    if (nextBrightness === e.mood.brightness && nextDensity === e.mood.density) return;
    e.mood.brightness = nextBrightness;
    e.mood.density = nextDensity;
    moodShape(nextBrightness, nextDensity, e.shape);
    const now = e.context.currentTime;
    applyTone(e, now, 0.9);
    if (e.running && !e.paused) e.graph.roomWet.gain.setTargetAtTime(e.shape.room, now, 1.2);
}

// Flow V4: Flow mode layer, 0 (off) or 1..3 (FLOW_LEVELS), gentle for
// Voyage. Cheap and idempotent (safe every frame): it only sets targets;
// the scheduler glides each tier in on the grid and out over a bar.
export function setFlow(e: Engine, value: number, gentle = false) {
    const depth = Number.isFinite(value) ? Math.max(0, Math.min(FLOW_LEVELS, Math.floor(value))) : 0;
    if (depth === e.flowTarget.level && (gentle === true) === e.flowTarget.gentle) return;
    flowShape(depth, gentle === true, e.flowTarget);
}

// Flow V4: storm pressure (danger 0..1, tension 0..2). Idempotent; the
// tone glides (0.5 s), note volumes follow from the next scheduled step.
export function setStorm(e: Engine, danger: number, tension = 0) {
    const d = Number.isFinite(danger) ? Math.max(0, Math.min(1, danger)) : 0;
    const tensionLevel = Number.isFinite(tension) ? Math.max(0, Math.min(2, Math.floor(tension))) : 0;
    const { stormTarget } = e;
    if (d === stormTarget.danger && tensionLevel === stormTarget.ostinato + stormTarget.heartbeat) return;
    const before = stormTarget.tone;
    stormShape(d, tensionLevel, stormTarget);
    if (stormTarget.tone !== before) applyTone(e, e.context.currentTime, 0.5);
}

export function getFlow(e: Engine) {
    return { level: e.flowTarget.level, drums: e.mixDrums, arp: e.mixArp, pad: e.mixPad };
}

export function getStorm(e: Engine) {
    return { danger: e.stormTarget.danger, tone: e.stormTarget.tone, ostinato: e.mixOstinato, heartbeat: e.mixHeart };
}
