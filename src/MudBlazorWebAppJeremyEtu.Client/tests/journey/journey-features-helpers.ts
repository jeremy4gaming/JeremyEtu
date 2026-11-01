import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import type { Rail } from '../../Scripts/journey/Features.ts';
import type { JourneyLevel, RunMode } from '../../Scripts/journey/runtime/State.ts';
import type { SimState } from '../../Scripts/journey/runtime/Simulation.ts';
import { required } from '../../Scripts/shared/required.ts';

// Partagé par les tests de mécaniques (journey-features-*.test.ts). Les stubs
// doivent être enregistrés avant tout import de Simulation.ts : ce module est
// donc importé en premier par chaque fichier de test.
const stubs: Record<string, string> = {
    'World.ts': 'export function updateChunks() {} export function disposeObject() {}',
    'RiderPose.ts': 'export function updateRider() {}',
    'Feedback.ts':
        [
            'landingFeedback',
            'pickupFeedback',
            'announce',
            'grindFeedback',
            'cadenceFeedback',
            'grabFeedback',
            'glideFeedback',
        ]
            .map((name) => `export function ${name}(state, a) { (globalThis.__feedback ??= []).push(['${name}', a]); }`)
            .join('\n') +
        // Onboarding: the notice line is free unless a test says otherwise (__noticeBusy).
        '\nexport function noticeFree() { return !globalThis.__noticeBusy; }',
    'Audio.ts': `export function playSfx(state, name, params) { (globalThis.__sfx ??= []).push([name, params]); }
export function musicSting() {} export function musicAccent() {}`,
    'Hud.ts': 'export function saveBest() {}',
};
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (/\/runtime\/(Simulation|Onboarding|Hazards|sim\/[A-Za-z]+)\.ts/.test(context.parentURL ?? '')) {
            const stub = Object.entries(stubs).find(([file]) => specifier.replace(/^(\.\.?\/)+/, '') === file);
            if (stub) return { url: `data:text/javascript,${encodeURIComponent(stub[1])}`, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    },
});

export const F = await import('../../Scripts/journey/Features.ts');
export const { ACT_LENGTH, SKYWAY_START, SKYWAY_END, skywayHeight, launchVelocity, launchSpeed } =
    await import('../../Scripts/journey/WorldSequence.ts');
export const { terrainHeight, terrainSlope } = await import('../../Scripts/journey/Terrain.ts');
export const { createState } = await import('../../Scripts/journey/runtime/State.ts');
export const { resetPlayer, step, jump, releaseInAir } = await import('../../Scripts/journey/runtime/Simulation.ts');
export const { createEventBus, validateEvent, STEP_ORDER } = await import('../../Scripts/journey/meta/Events.ts');
export const { comboActive, LATE_GRAB_TOLERANCE } = await import('../../Scripts/journey/Combo.ts');

export const IDS = ['aube-des-dunes', 'les-falaises-roses', 'jardins-du-ciel', 'arches-de-lune'];
const readLevel = async (id: string): Promise<JourneyLevel> =>
    JSON.parse(
        await readFile(
            new URL(`../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/${id}.json`, import.meta.url),
            'utf8'
        )
    );
export const levels = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await readLevel(id)])));
export const DT = 1 / 120;
export const sink = globalThis as unknown as {
    __sfx: [string, Record<string, number>][];
    __feedback: [string, string][];
    __noticeBusy: boolean;
};

export interface SimEvent {
    type: string;
    t: number;
    kind: string;
    exit: string;
    cadence: boolean;
    index: number;
    thermalId: number;
    seconds: number;
    distance: number;
    points: number;
    tricks: number;
    railId: number;
    fromAir: boolean;
    length: number;
    cause: string;
}

export function makeRun(id = 'aube-des-dunes', mode: RunMode = 'libre') {
    sink.__sfx = [];
    sink.__feedback = [];
    const state = createState() as SimState;
    state.level = levels[id];
    state.mode = mode;
    state.events = createEventBus({
        onError: (error) => {
            throw error;
        },
    });
    const events: SimEvent[] = [];
    state.events.on('*', (payload, type) => {
        assert.equal(validateEvent(type, payload), null, `${type} payload`);
        events.push({ type, ...(payload as object) } as SimEvent);
    });
    resetPlayer(state);
    state.playing = true;
    return { state, events };
}

export function fly(state: SimState, x: number, height: number, vy = -1) {
    state.x = x;
    state.y = height;
    state.vy = vy;
    state.grounded = false;
    state.airTime = 0.5;
    state.coyote = 0;
    state.rotation = 0;
    state.airRotation = 0;
}

export function run(state: SimState, seconds: number, until: () => boolean = () => false) {
    for (let t = 0; t < seconds; t += DT) {
        step(state, DT);
        if (until()) return true;
    }
    return false;
}

export function assertStepOrder(events: SimEvent[]) {
    for (let i = 1; i < events.length; i++) {
        const event = required(events[i], `events[${i}]`);
        const previous = required(events[i - 1], `events[${i - 1}]`);
        if (event.t !== previous.t) continue;
        assert.ok(
            STEP_ORDER.indexOf(event.type) >= STEP_ORDER.indexOf(previous.type),
            `${previous.type} then ${event.type} in one step`
        );
    }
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
export function tap(state: SimState, steps: number) {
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

// --- R4 onboarding hints and roll-off balance -------------------------------
export const { ONBOARD, ONBOARD_ALL, ONBOARD_TEXT, ONBOARD_RUN_LIMIT, ONBOARD_GRAB_ACT, onboardingMask } =
    await import('../../Scripts/journey/runtime/Simulation.ts');
export const hints = () =>
    sink.__feedback
        .filter(([name, message]) => name === 'announce' && (Object.values(ONBOARD_TEXT) as string[]).includes(message))
        .map(([, message]) => message);

export function ground(state: SimState, x: number, speed: number) {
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
