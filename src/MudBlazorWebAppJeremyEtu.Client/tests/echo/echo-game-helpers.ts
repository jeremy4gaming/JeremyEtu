import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { makeFoe } from '../../Scripts/echo/game/Foes.ts';
import { createSimulation, stepSimulation, FIXED_STEP } from '../../Scripts/echo/game/Simulation.ts';
import type { Foe, Intent, Platform, Portal, SimEvent, SimState } from '../../Scripts/echo/game/Simulation.ts';
import type { FoeSpec } from '../../Scripts/echo/game/Foes.ts';

const client = new URL('../../', import.meta.url);
export const source = (path: string) => readFileSync(new URL(path, client), 'utf8');
// Le jeu est découpé : Game.ts assemble, les sous-systèmes sont dans game/game/.
export const GAME_MODULES = readdirSync(new URL('Scripts/echo/game/game/', client)).map((file) => `game/${file}`);
export const gameSource = () =>
    ['Game.ts', ...GAME_MODULES].map((file) => source(`Scripts/echo/game/${file}`)).join('\n');

export type IntentFn = (state: SimState, index: number) => Intent;
export type HubPortal = Portal & { art?: { theme?: string }; label?: string };
export type Moving = Platform & { motion: NonNullable<Platform['motion']> };
export function must<T>(value: T | null | undefined, message?: string): T {
    assert.ok(value !== null && value !== undefined, message ?? 'valeur manquante');
    return value;
}

export function run(state: SimState, seconds: number, intent: IntentFn = () => ({})) {
    const steps = Math.round(seconds / FIXED_STEP);
    const events: SimEvent[] = [];
    for (let index = 0; index < steps && !state.finished && !state.entering; index++) {
        stepSimulation(state, intent(state, index));
        events.push(...state.events);
    }
    return events;
}
export function arena(...extra: Platform[]) {
    const state = createSimulation(courseLevel('jardins5'));
    // Unit sandbox: a lone flat floor, no hills, springs, drafts, gates or
    // pickups from the authored course to interfere with the mechanic under test.
    state.foes = [];
    state.level.enemies = [];
    state.level.hazards = [];
    state.level.platforms = [{ id: 'g0', x: -8, y: -8, w: 80, h: 8, kind: 'ground' }];
    state.level.platforms.push(...extra);
    state.level.springs = [];
    state.level.updrafts = [];
    state.level.pickups = [];
    state.level.gates = [];
    state.level.checkpoints = [{ x: 0, y: 0 }];
    state.level.events = [];
    state.level.length = 72;
    return state;
}
export const wall = (x: number, height: number, runnable = true, width = 3): Platform => ({
    id: `wall-${x}`,
    x,
    y: -2,
    w: width,
    h: height + 2,
    kind: 'wall',
    runnable,
});
export const foeAt = (
    state: SimState,
    x: number,
    id = `f${x}`,
    kind = 'ronceur',
    y = 0,
    extra: Partial<FoeSpec> = {}
): Foe => {
    const foe = makeFoe({ id, x, y, kind, patrol: 0, ...extra });
    state.foes.push(foe);
    return foe;
};
export function bossArena() {
    const state = arena();
    const boss = foeAt(state, 24, 'boss', 'gardien', 0, { arena: { from: 16, to: 30 } });
    state.level.gateX = 36;
    state.level.length = 40;
    state.player.x = 8;
    return { state, boss };
}
export function reaches(state: SimState, seconds: number, intent: IntentFn, height: number) {
    let landed = null;
    for (let index = 0; index < seconds * 120 && !landed; index++) {
        stepSimulation(state, intent(state, index));
        if (state.player.grounded && state.player.y > height) landed = { x: state.player.x, y: state.player.y };
    }
    return landed;
}
