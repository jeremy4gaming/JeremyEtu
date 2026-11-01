// Fixtures partagées des tests du terrain procédural (Terrain, WorldSequence, Sequence, Story, runtime).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import type { Layout, LayoutSource, Relic as WorldRelic, TerrainPhrase } from '../../Scripts/journey/WorldSequence.ts';
import type { ChasmGap, TerrainPlan } from '../../Scripts/journey/Terrain.ts';
import type { JourneyLevel, JourneyState, RunMode } from '../../Scripts/journey/runtime/State.ts';
import { required } from '../../Scripts/shared/required.ts';

// Simulation's presentation imports pull three.js: replaced by recording stubs.
const stubs: Record<string, string> = {
    'World.ts': 'export function updateChunks() {} export function disposeObject() {}',
    'RiderPose.ts': 'export function updateRider() {}',
    'Feedback.ts':
        ['landingFeedback', 'pickupFeedback', 'grindFeedback', 'cadenceFeedback', 'grabFeedback', 'glideFeedback']
            .map((name) => `export function ${name}() {}`)
            .join('\n') +
        '\nexport function announce(state, message) { (globalThis.__notices ??= []).push(message); }' +
        '\nexport function noticeFree() { return !globalThis.__noticeBusy; }',
    'Audio.ts': `export function playSfx(state, name) { (globalThis.__sfx ??= []).push(name); }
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

export const T = await import('../../Scripts/journey/Terrain.ts');
export const W = await import('../../Scripts/journey/WorldSequence.ts');
export const F = await import('../../Scripts/journey/Features.ts');
export const S = await import('../../Scripts/journey/Story.ts');
export const { createSequence, segmentsFromChapters, TRANSITION_HALF } =
    await import('../../Scripts/journey/Sequence.ts');
export const { CHAPTERS, LEVEL_IDS, DEFAULT_FEATURES } = await import('../../Scripts/journey/meta/Catalog.ts');
export const { createState } = await import('../../Scripts/journey/runtime/State.ts');
export const { resetPlayer, step, jump, HAZARD } = await import('../../Scripts/journey/runtime/Simulation.ts');
export const { createEventBus, validateEvent } = await import('../../Scripts/journey/meta/Events.ts');

export const { terrainHeight, terrainSlope } = T;
export const {
    ACT_LENGTH,
    forkOfAct,
    forkAt,
    gapAt,
    hazardAt,
    phraseAt,
    skywayHeight,
    skywayProfileHeight,
    landingRoute,
    skywayEntrance,
    nextTravelSpeed,
    launchVelocity,
    launchSpeed,
    launchAheadSlope,
    airGravity,
    FACE_LOOKBACK,
    FLOW,
    VOYAGE_FLOW,
    difficultyTier,
    DIFFICULTY_TIERS,
} = W;

export const IDS = Object.values(LEVEL_IDS);
export const ORIGINAL = ['aube-des-dunes', 'les-falaises-roses', 'jardins-du-ciel', 'arches-de-lune'] as const;
export type LevelId = (typeof IDS)[number];
export type Phrase = TerrainPhrase & { lip: number; edge: number; land: number };
export type SeededLevel = JourneyLevel & { seed: number; mode: string; plan: TerrainPlan };
export type TerrainLayout = Omit<Layout, 'gaps' | 'relics' | 'phrases'> & {
    gaps: readonly ChasmGap[];
    relics: readonly WorldRelic[];
    phrases: readonly Phrase[];
};
export type RunEvent = [string, Record<string, unknown>];
export type Surface = (x: number) => number;
export const num = (value: number | null) => {
    assert.ok(value !== null);
    return value;
};
export const actLayout = (source: LayoutSource, act: number) => {
    const layout = W.actLayout(source, act);
    assert.ok(layout);
    return layout as TerrainLayout;
};
export const seededLevel = (level: JourneyLevel, seed?: number, mode?: string) => {
    const seeded = T.seededLevel(level, seed, mode);
    assert.ok(seeded?.plan);
    return seeded as SeededLevel;
};
export const readLevel = async (id: string): Promise<JourneyLevel> =>
    JSON.parse(
        await readFile(
            new URL(`../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/${id}.json`, import.meta.url),
            'utf8'
        )
    );
export const raw = Object.fromEntries(
    await Promise.all(IDS.map(async (id): Promise<[LevelId, JourneyLevel]> => [id, await readLevel(id)]))
) as Record<LevelId, JourneyLevel>;
export const rawLevel = (id: string): JourneyLevel => required(raw[id], `raw[${id}]`);
export const MODES = ['libre', 'voyage', 'zen'];
export const SEEDS = [1, 4242, 0xdeadbeef];
export const ACTS = 84; // 20.16 km
export const DT = 1 / 120;
export const FOOT = F.RIDER_FOOT;
export const slopeOf = (h: (x: number) => number, x: number) => (h(x + 0.25) - h(x - 0.25)) * 2;
// Simulation.launchSlope: a chasm's void reads level (no far-wall "cliff ahead").
export const solidSlope = (level: JourneyLevel, x: number) =>
    gapAt(level, x) ? 0 : slopeOf((at: number) => terrainHeight(level, at), x);

export function inVoid(level: LayoutSource, x: number, margin = 0) {
    const gaps = W.actLayout(level, Math.floor(x / ACT_LENGTH))?.gaps ?? [];
    return gaps.some((gap) => x > gap.x0 - margin && x < gap.x1 + margin);
}

// Independent replay of the guaranteed line (Simulation.step / jump order):
// hold from `x0` at the travel floor under the worst headwind, release at `release`.
export function guaranteedLine(level: SeededLevel, x0: number, release: number, profile = FLOW) {
    const ground = (at: number) => terrainHeight(level, at);
    let x = x0,
        v = profile.floor,
        held = 0;
    while (x < release) {
        v = nextTravelSpeed(v, slopeOf(ground, x), true, DT, true, profile);
        v = Math.max(Math.min(v, profile.floor), v - 0.22 * DT);
        x += v * DT;
        held += DT;
    }
    const solid = (at: number) => solidSlope(level, at);
    const charge = Math.min(1, held * 1.8),
        slope = solid(x);
    const vx = launchSpeed(v, charge, profile.cap);
    const ahead = launchAheadSlope(solid, x, vx);
    const back = v * FACE_LOOKBACK;
    const face = Math.max(0, slope, solid(x - back * 0.5), solid(x - back));
    return { x, y: ground(x) + FOOT, vx, vy: launchVelocity(v, slope, charge, ahead, face, false), speed: v, charge };
}

export function* arc(launch: { x: number; y: number; vx: number; vy: number }, profile = FLOW, steps = 1200) {
    let { x, y, vy, vx: v } = launch;
    for (let i = 0; i < steps; i++) {
        v = nextTravelSpeed(v, 0, false, DT, false, profile);
        x += v * DT;
        vy -= airGravity(v) * DT;
        y += vy * DT;
        yield { x, y, vy };
    }
}

// --- runtime harness (real Simulation.step) ---
export function makeRun(level: JourneyLevel, mode: RunMode = 'libre', sequence: JourneyState['sequence'] = null) {
    const state = createState();
    state.level = level;
    state.sequence = sequence;
    state.mode = mode;
    state.events = createEventBus();
    const events: RunEvent[] = [];
    state.events.on('*', (payload, type) => {
        const error = validateEvent(type, payload);
        assert.equal(error, null, error ?? '');
        events.push([type, payload as Record<string, unknown>]);
    });
    resetPlayer(state);
    state.playing = true;
    return Object.assign(state, { events_: events });
}
export function place(state: JourneyState, x: number, speed: number) {
    Object.assign(state, {
        x,
        y: terrainHeight(state.level, x) + FOOT,
        vy: 0,
        grounded: true,
        route: 'ground',
        speed,
        rotation: 0,
        airRotation: 0,
        wipeout: 0,
        charge: 0,
    });
}
