// Shared by the Flow tests (a helper, not a test file): a rider placed in the air, a press, and the tricks that were
// read.
import assert from 'node:assert/strict';
import { DT, Sim, T } from '../bots/bots.ts';
import type { BotState } from '../bots/bots.ts';
import { flowGain } from '../../../Scripts/journey/flow-mode.ts';
import { only } from '../support/events.ts';
import { TURN } from '../../../Scripts/shared/math.ts';

export const FOOT = 0.45;
export const X0 = 180; // authored intro (act 0) past its fork (62–174): no hazards, no deck overhead

// Airborne at x, `height` above the ground, with vy and a finished spin.
export function air(
    state: BotState,
    x: number,
    height: number,
    vy: number,
    { turns = 0, dir = -1, airTime = 1 }: { turns?: number; dir?: number; airTime?: number } = {}
) {
    Object.assign(state, {
        x,
        y: T.terrainHeight(state.level, x) + FOOT + height,
        vy,
        grounded: false,
        coyote: 0,
        airTime,
        rotation: dir * turns * TURN,
        airRotation: turns * TURN,
        spinDir: turns ? dir : 0,
        route: 'ground',
        wipeout: 0,
        pressed: false,
        holdTime: 0,
        speed: 12,
    });
}

export function land(state: BotState, seconds = 4) {
    for (let t = 0; t < seconds && !state.grounded; t += DT) Sim.step(state, DT);
    assert.ok(state.grounded, 'landed');
}

export function press(state: BotState) {
    state.pressed = true;
    state.inputOwner = 'Space';
}
export const unpress = (state: BotState) => {
    Sim.release(state, 'Space');
};

// Flow started through the gauge on the next step (grounded, in the intro).
export function startFlow(state: BotState) {
    flowGain(state.flow, 1);
    Sim.step(state, DT);
    assert.equal(state.flow.active, true);
}

export const tricksOf = (state: BotState) => only(state.recorded, 'trick');
