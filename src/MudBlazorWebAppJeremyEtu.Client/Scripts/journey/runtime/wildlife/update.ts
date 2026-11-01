// Per-frame wildlife update: time and density, the act plan, the camera frame, the
// rare-event schedule, then every pool drawn in the fixed order below.
import { ACT_LENGTH } from '../../WorldSequence.ts';
import type { JourneyState } from '../State.ts';
import { FALLBACK_FOG } from './constants.ts';
import { planAct, readConditions, recordWeather } from './conditions.ts';
import { drawFennec } from './fennec.ts';
import { drawFlock, drawPerch } from './fauna.ts';
import { drawSkinks } from './ground.ts';
import { beginPool, finishPool } from './pool.ts';
import { drawMotes } from './motes.ts';
import { advanceEvent, drawEvent, triggerEvent } from './rare.ts';
import { readFrame } from './view.ts';
import type { WildlifeFrame, WildlifeSystem } from './types.ts';

export function updateWildlife(state: JourneyState, delta: number) {
    const wildlife = state.wildlife,
        camera = state.camera,
        level = state.level;
    if (!wildlife || wildlife.disposed || !camera || !level) return;
    const dt = state.paused ? 0 : Math.max(0, Math.min(Number(delta) || 0, 0.05));
    wildlife.time += dt;
    wildlife.density = effectsDensity(state);
    const x = Number.isFinite(state.x) ? state.x : 0;
    if (x < wildlife.lastX - 20) resetTransient(wildlife);
    wildlife.lastX = x;
    const act = Math.max(0, Math.floor(x / ACT_LENGTH));
    const local = x - act * ACT_LENGTH;
    const seed = (state.runSeed ?? 0) >>> 0;
    readConditions(state, wildlife, act);
    recordWeather(wildlife, act, local);
    // Re-plan when the act or seed changes, and once more if the weather cell
    // settled on another kind after the boundary ramp (act-local 48).
    if (needsReplan(wildlife, seed, act, local)) planAct(state, wildlife, seed, act, level);
    const frame = readFrame(camera, wildlife);
    triggerEvent(state, wildlife, seed, act, local, frame);
    advanceEvent(wildlife, dt);
    drawFrame(state, wildlife, frame, dt, x);
}

function effectsDensity(state: JourneyState) {
    const density = state.performance?.tier?.wildlife;
    return density > 0 && density < 1 ? density : 1;
}

function needsReplan(wildlife: WildlifeSystem, seed: number, act: number, local: number): boolean {
    return (
        act !== wildlife.plan.act ||
        seed !== wildlife.seed ||
        (local >= 48 && wildlife.conditions.weather !== wildlife.planWeather)
    );
}

function drawFrame(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, dt: number, x: number) {
    const anchor = Math.round(frame.camX);
    beginPool(wildlife.birds, anchor);
    beginPool(wildlife.motes, anchor);
    beginPool(wildlife.figures, anchor);
    const fog = state.environment?.fogColor ?? state.scene?.fog?.color ?? FALLBACK_FOG;
    drawFlock(wildlife, frame, fog, dt);
    drawPerch(state, wildlife, frame, fog, x);
    drawFennec(state, wildlife, frame, fog, x, dt);
    drawSkinks(state, wildlife, frame, fog, x);
    drawMotes(state, wildlife, frame, x);
    if (wildlife.event) drawEvent(state, wildlife, frame, fog, x);
    finishPool(wildlife.birds);
    finishPool(wildlife.motes);
    finishPool(wildlife.figures);
    wildlife.instances = wildlife.birds.cursor + wildlife.motes.cursor + wildlife.figures.cursor;
    wildlife.draws =
        Number(wildlife.birds.cursor > 0) + Number(wildlife.motes.cursor > 0) + Number(wildlife.figures.cursor > 0);
}

function resetTransient(wildlife: WildlifeSystem) {
    wildlife.event = null;
    wildlife.eventAct = -1;
    wildlife.eventAge = 0;
    wildlife.checkedAct = -1;
    wildlife.flush.active = false;
    wildlife.flush.act = -1;
    wildlife.fennec.phase = 0;
    wildlife.fennec.act = -1;
    wildlife.plan.act = -1;
    wildlife.flockLive = 0;
    wildlife.memoryTag.fill(-1);
}
