import type { Rail } from '../../../Scripts/journey/features.ts';
import type { RunMode } from '../../../Scripts/journey/run-mode.ts';
import type { JourneyState, JourneyLevel } from '../../../Scripts/journey/runtime/state.ts';
import { eventsOf } from '../support/events.ts';
import { presented, stubPresentation } from '../support/stub-modules.ts';
import { readLevel } from '../support/level-files.ts';

// Shared by the tests of the mechanics. Import it first in each test file: the stubs must be registered before
// simulation.ts is loaded.
stubPresentation();

export const F = await import('../../../Scripts/journey/features.ts');
const W = await import('../../../Scripts/journey/world-sequence.ts');
export const { ACT_LENGTH, SKYWAY_START, SKYWAY_END, forkOfAct, skywayHeight, launchVelocity, launchSpeed } = W;
export const { terrainHeight, terrainSlope } = await import('../../../Scripts/journey/terrain.ts');
export const { createState } = await import('../../../Scripts/journey/runtime/state.ts');
export const { resetPlayer, step, release } = await import('../../../Scripts/journey/runtime/simulation.ts');
export const { comboActive, LATE_GRAB_TOLERANCE } = await import('../../../Scripts/journey/combo.ts');
export { comboHeld } from '../combo/helpers.ts';

export const IDS = ['aube-des-dunes', 'les-falaises-roses', 'jardins-du-ciel', 'arches-de-lune'];
export const levels = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await readLevel(id)])));
export const DT = W.STEP;

export function makeRun(id = 'aube-des-dunes', mode: RunMode = 'libre') {
    presented.sounds = [];
    presented.notices = [];
    const state = createState();
    state.level = levels[id];
    state.mode = mode;
    const events = eventsOf(state);
    resetPlayer(state);
    state.playing = true;
    return { state, events };
}

export function fly(state: JourneyState, x: number, height: number, vy = -1) {
    state.x = x;
    state.y = height;
    state.vy = vy;
    state.grounded = false;
    state.airTime = 0.5;
    state.coyote = 0;
    state.rotation = 0;
    state.airRotation = 0;
}

export function run(state: JourneyState, seconds: number, until: () => boolean = () => false) {
    for (let t = 0; t < seconds; t += DT) {
        step(state, DT);
        if (until()) return true;
    }
    return false;
}

export function firstRail(level: JourneyLevel | null, predicate: (rail: Rail) => boolean = () => true) {
    for (let act = 1; act < 40; act++) {
        const rail = F.actFeatures(level, act).rails.find(
            (r) => r.route === 'ground' && r.length >= 16 && predicate(r)
        );
        if (rail) return rail;
    }
    throw new Error('no rail');
}
export function tap(state: JourneyState, steps: number) {
    state.pressed = true;
    state.inputOwner = 'Space';
    for (let i = 0; i < steps; i++) step(state, DT);
    state.pressed = false;
    state.inputOwner = null;
    step(state, DT);
}
export function firstThermal(level: JourneyLevel | null) {
    for (let act = 3; act < 40; act++) {
        const thermal = F.actFeatures(level, act).thermals[0];
        if (thermal) return thermal;
    }
    throw new Error('no thermal');
}

// --- Onboarding hints and roll-off balance -------------------------------
export const { ONBOARD, ONBOARD_ALL, ONBOARD_GRAB_ACT, ONBOARD_RUN_LIMIT, ONBOARD_TEXT, onboardingMask } =
    await import('../../../Scripts/journey/runtime/onboarding.ts');
export const { jump } = await import('../../../Scripts/journey/runtime/simulation/launch.ts');
export const hints = () =>
    presented.notices.filter((message) => (Object.values(ONBOARD_TEXT) as string[]).includes(message));

export function ground(state: JourneyState, x: number, speed: number) {
    Object.assign(state, {
        x,
        y: terrainHeight(state.level, x) + 0.45,
        vy: 0,
        grounded: true,
        route: 'ground',
        speed,
        rotation: 0,
        airRotation: 0,
        rail: null,
        wing: false,
    });
}
