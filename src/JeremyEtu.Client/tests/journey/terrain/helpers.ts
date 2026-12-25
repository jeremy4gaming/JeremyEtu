// Fixtures shared by the tests of the generated terrain.
import assert from 'node:assert/strict';
import type {
    Chasm,
    Layout,
    LayoutSource,
    Relic as WorldRelic,
    TerrainPhrase,
} from '../../../Scripts/journey/world-sequence.ts';
import { RUN_MODES, type RunMode } from '../../../Scripts/journey/run-mode.ts';
import type { JourneyLevel, JourneyState } from '../../../Scripts/journey/runtime/state.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { eventsOf } from '../support/events.ts';
import { stubPresentation } from '../support/stub-modules.ts';
import { readLevel } from '../support/level-files.ts';
import type { TerrainPlan } from '../../../Scripts/journey/terrain/types.ts';
export { VOYAGE_FLOW } from '../../../Scripts/journey/world-sequence/travel.ts';
export { skywayEntrance } from '../../../Scripts/journey/world-sequence/route.ts';

stubPresentation();

const T = await import('../../../Scripts/journey/terrain.ts');
export const W = await import('../../../Scripts/journey/world-sequence.ts');
export const F = await import('../../../Scripts/journey/features.ts');
export const S = await import('../../../Scripts/journey/story.ts');
export const { createSequence, TRANSITION_HALF } = await import('../../../Scripts/journey/sequence.ts');
const Catalog = await import('../../../Scripts/journey/meta/catalog.ts');
const { createState } = await import('../../../Scripts/journey/runtime/state.ts');
const Simulation = await import('../../../Scripts/journey/runtime/simulation.ts');
export const { HAZARD } = await import('../../../Scripts/journey/runtime/hazards.ts');
export const { jump } = await import('../../../Scripts/journey/runtime/simulation/launch.ts');

export const { CHAPTERS } = Catalog;
export const { step } = Simulation;
export const { terrainHeight, terrainSlope } = T;
export const {
    ACT_LENGTH,
    forkOfAct,
    forkAt,
    gapAt,
    skywayHeight,
    skywayProfileHeight,
    landingRoute,
    launchVelocity,
    launchSpeed,
    launchAheadSlope,
    FLOW,
} = W;
const { nextTravelSpeed, airGravity, FACE_LOOKBACK } = W;

export const IDS = Object.values(Catalog.LEVEL_IDS);
export const ORIGINAL = ['aube-des-dunes', 'les-falaises-roses', 'jardins-du-ciel', 'arches-de-lune'] as const;
type LevelId = (typeof IDS)[number];
export type Phrase = TerrainPhrase & { lip: number; edge: number; land: number };
export type SeededLevel = JourneyLevel & { seed: number; mode: string; plan: TerrainPlan };
export type TerrainLayout = Omit<Layout, 'relics' | 'phrases'> & {
    relics: readonly WorldRelic[];
    phrases: readonly Phrase[];
};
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
export const widthOf = ({ x0, x1 }: Chasm) => x1 - x0;
/** Where the push towards a chasm starts. */
export const approachOf = ({ phrases }: TerrainLayout, gap: Chasm) =>
    required(
        phrases.find(({ type, lip }) => type === 'chasm' && lip === gap.x0),
        'chasm phrase'
    ).x0;
/** From 0, calm, to 4, for experts. */
export const tierAt = (source: LayoutSource, x: number) => actLayout(source, Math.floor(x / ACT_LENGTH)).tier;
export const seededLevel = (level: JourneyLevel, seed: number, mode?: RunMode) => {
    const seeded = T.seededLevel(level, seed, mode);
    assert.ok(seeded?.plan);
    return seeded as SeededLevel;
};
const raw = Object.fromEntries(
    await Promise.all(IDS.map(async (id): Promise<[LevelId, JourneyLevel]> => [id, await readLevel(id)]))
) as Record<LevelId, JourneyLevel>;
export const rawLevel = (id: string): JourneyLevel => required(raw[id], `raw[${id}]`);
export const MODES = RUN_MODES;
export const SEEDS = [1, 4242, 0xdeadbeef];
export const ACTS = 84; // 20.16 km
export const DT = W.STEP;
export const FOOT = W.RIDER_FOOT;
export const slopeOf = (h: (x: number) => number, x: number) => (h(x + 0.25) - h(x - 0.25)) * 2;
// launchSlope of simulation.ts: a chasm's void reads level (no far-wall "cliff ahead").
export const solidSlope = (level: JourneyLevel, x: number) =>
    gapAt(level, x) ? 0 : slopeOf((at: number) => terrainHeight(level, at), x);

export function inVoid(level: LayoutSource, x: number, margin = 0) {
    const gaps = W.actLayout(level, Math.floor(x / ACT_LENGTH))?.gaps ?? [];
    return gaps.some((gap) => x > gap.x0 - margin && x < gap.x1 + margin);
}

// Independent replay of the guaranteed line (same order as step and jump of simulation.ts):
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

// --- runtime harness (real step of simulation.ts) ---
export function makeRun(level: JourneyLevel, mode: RunMode = 'libre', sequence: JourneyState['sequence'] = null) {
    const state = createState();
    state.level = level;
    state.sequence = sequence;
    state.mode = mode;
    const recorded = eventsOf(state);
    Simulation.resetPlayer(state);
    state.playing = true;
    return Object.assign(state, { recorded });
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
