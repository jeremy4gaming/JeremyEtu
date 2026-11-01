import type { Engine } from './engine.ts';
import { FALL_GRACE_STEPS, LAYER_FALL, LAYER_RISE, MIN_DWELL_STEPS } from './score.ts';

export function resetIntensity(e: Engine) {
    e.requested = e.level = e.direction = 0;
    e.requestStep = 0;
    e.levelStep = -MIN_DWELL_STEPS;
    e.urgent = false;
    e.mixPulse = e.mixBright = 0;
    e.mixDrums = e.mixArp = e.mixPad = e.mixOstinato = e.mixHeart = 0;
}

const approach = (mix: number, target: number) =>
    target > mix ? Math.min(target, mix + LAYER_RISE) : Math.max(target, mix - LAYER_FALL);

// Runs once per scheduled step, before intensity and notes.
export function advanceIntensity(e: Engine) {
    if (e.requested === e.level) e.urgent = false;
    else {
        const rising = e.requested > e.level;
        const boundary = rising || e.urgent ? e.step % 2 === 0 : e.step % 8 === 0;
        const settled = e.urgent || (rising && e.direction > 0) || e.step - e.levelStep >= MIN_DWELL_STEPS;
        const held = rising || e.urgent || e.step - e.requestStep >= FALL_GRACE_STEPS;
        if (boundary && settled && held) {
            e.direction = rising ? 1 : -1;
            e.level = e.requested;
            e.levelStep = e.step;
            e.urgent = false;
        }
    }
    e.mixPulse = approach(e.mixPulse, e.level >= 1 ? 1 : 0);
    e.mixBright = approach(e.mixBright, e.level >= 2 ? 1 : 0);
    // Flow V4 layers: in over half a bar, out over a bar, note by note.
    e.mixDrums = approach(e.mixDrums, e.flowTarget.drums);
    e.mixArp = approach(e.mixArp, e.flowTarget.arp);
    e.mixPad = approach(e.mixPad, e.flowTarget.pad);
    e.mixOstinato = approach(e.mixOstinato, e.stormTarget.ostinato);
    e.mixHeart = approach(e.mixHeart, e.stormTarget.heartbeat);
}

// Cheap and idempotent: safe to call every frame or HUD tick. Only records
// the wish; the scheduler commits it on the next suitable beat or bar.
export function setIntensity(e: Engine, value: number) {
    const next = value >= 2 ? 2 : value >= 1 ? 1 : 0;
    if (next === e.requested) return;
    e.requested = next;
    e.requestStep = e.step;
    e.urgent = false;
}
