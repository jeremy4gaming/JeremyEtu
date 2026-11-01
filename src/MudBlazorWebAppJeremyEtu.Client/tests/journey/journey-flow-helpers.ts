// Helpers partagés par les tests Flow (module d'aide, pas un fichier de test) :
// fabrique de partie, placement en l'air, appui de touche et lecture des tricks.
import assert from 'node:assert/strict';
import { DT, makeRun as makeBotRun, Sim, T } from './journey-bots.ts';
import type { BotState } from './journey-bots.ts';
import { flowGain } from '../../Scripts/journey/FlowMode.ts';
import type { SimExtra } from '../../Scripts/journey/runtime/Simulation.ts';

export type Run = BotState & Pick<SimExtra, 'stretchGrabs' | 'pressGround' | 'trickCallout'>;
export const makeRun = (...args: Parameters<typeof makeBotRun>) => makeBotRun(...args) as Run;

export const TAU = Math.PI * 2;
export const FOOT = 0.45;
export const X0 = 180; // authored intro (act 0) past its fork (62–174): no hazards, no deck overhead

// Airborne at x, `height` above the ground, with vy and a finished spin.
export function air(
    state: Run,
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
        rotation: dir * turns * TAU,
        airRotation: turns * TAU,
        spinDir: turns ? dir : 0,
        route: 'ground',
        wipeout: 0,
        pressed: false,
        holdTime: 0,
        speed: 12,
    });
}

export function land(state: Run, seconds = 4) {
    for (let t = 0; t < seconds && !state.grounded; t += DT) Sim.step(state, DT);
    assert.ok(state.grounded, 'landed');
}

export function press(state: Run) {
    state.pressed = true;
    state.inputOwner = 'Space';
}
export function unpress(state: Run) {
    if (!state.grounded && state.coyote <= 0) Sim.releaseInAir(state);
    state.pressed = false;
    state.inputOwner = null;
}

// Flow started through the gauge on the next step (grounded, in the intro).
export function startFlow(state: Run) {
    flowGain(state.flow!, 1);
    Sim.step(state, DT);
    assert.equal(state.flow!.active, true);
}

export const tricksOf = (state: Run) => state.recorded.filter(([type]) => type === 'trick').map(([, p]) => p);
