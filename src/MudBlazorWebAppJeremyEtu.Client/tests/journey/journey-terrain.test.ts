// Horizons 3.0 « Flow » V2 — seeded procedural terrain (Terrain.seededLevel,
// WorldSequence.actLayout): determinism, continuity and C1 at knot / act / chunk
// seams over 20 km for several seeds, every biome and mode; chasms clearable
// from a rider holding through the approach (pure re-simulation of every gap +
// the real runtime step), obstacle placement and contact, the difficulty ramp,
// per-act forks with deck gaps, relics on the generated line, features, the
// Voyage story on fixed chapter seeds, no tunnelling, and a small benchmark.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { Layout, LayoutSource, Relic as WorldRelic, TerrainPhrase } from '../../Scripts/journey/WorldSequence.ts';
import type { ChasmGap, TerrainPlan, TerrainPoint } from '../../Scripts/journey/Terrain.ts';
import type { PlacedMemory } from '../../Scripts/journey/Story.ts';
import type { JourneyLevel, JourneyState, RunMode } from '../../Scripts/journey/runtime/State.ts';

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
            const name = Object.keys(stubs).find((file) => specifier.replace(/^(\.\.?\/)+/, '') === file);
            if (name) return { url: `data:text/javascript,${encodeURIComponent(stubs[name])}`, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    },
});

const T = await import('../../Scripts/journey/Terrain.ts');
const W = await import('../../Scripts/journey/WorldSequence.ts');
const F = await import('../../Scripts/journey/Features.ts');
const S = await import('../../Scripts/journey/Story.ts');
const { createSequence, segmentsFromChapters, TRANSITION_HALF } = await import('../../Scripts/journey/Sequence.ts');
const { CHAPTERS, LEVEL_IDS, DEFAULT_FEATURES } = await import('../../Scripts/journey/meta/Catalog.ts');
const { createState } = await import('../../Scripts/journey/runtime/State.ts');
const { resetPlayer, step, jump, HAZARD } = await import('../../Scripts/journey/runtime/Simulation.ts');
const { createEventBus, validateEvent } = await import('../../Scripts/journey/meta/Events.ts');

const { terrainHeight, terrainSlope } = T;
const {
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

const IDS = Object.values(LEVEL_IDS);
const ORIGINAL = ['aube-des-dunes', 'les-falaises-roses', 'jardins-du-ciel', 'arches-de-lune'] as const;
type LevelId = (typeof IDS)[number];
type Phrase = TerrainPhrase & { lip: number; edge: number; land: number };
type SeededLevel = JourneyLevel & { seed: number; mode: string; plan: TerrainPlan };
type TerrainLayout = Omit<Layout, 'gaps' | 'relics' | 'phrases'> & {
    gaps: readonly ChasmGap[];
    relics: readonly WorldRelic[];
    phrases: readonly Phrase[];
};
type RunEvent = [string, Record<string, unknown>];
type Surface = (x: number) => number;
const num = (value: number | null) => {
    assert.ok(value !== null);
    return value;
};
const actLayout = (source: LayoutSource, act: number) => {
    const layout = W.actLayout(source, act);
    assert.ok(layout);
    return layout as TerrainLayout;
};
const seededLevel = (level: JourneyLevel, seed?: number, mode?: string) => {
    const seeded = T.seededLevel(level, seed, mode);
    assert.ok(seeded?.plan);
    return seeded as SeededLevel;
};
const readLevel = async (id: string): Promise<JourneyLevel> =>
    JSON.parse(
        await readFile(
            new URL(`../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/${id}.json`, import.meta.url),
            'utf8'
        )
    );
const raw = Object.fromEntries(
    await Promise.all(IDS.map(async (id): Promise<[LevelId, JourneyLevel]> => [id, await readLevel(id)]))
) as Record<LevelId, JourneyLevel>;
const MODES = ['libre', 'voyage', 'zen'];
const SEEDS = [1, 4242, 0xdeadbeef];
const ACTS = 84; // 20.16 km
const DT = 1 / 120;
const FOOT = F.RIDER_FOOT;
const slopeOf = (h: (x: number) => number, x: number) => (h(x + 0.25) - h(x - 0.25)) * 2;
// Simulation.launchSlope: a chasm's void reads level (no far-wall "cliff ahead").
const solidSlope = (level: JourneyLevel, x: number) =>
    gapAt(level, x) ? 0 : slopeOf((at: number) => terrainHeight(level, at), x);

function inVoid(level: LayoutSource, x: number, margin = 0) {
    const gaps = W.actLayout(level, Math.floor(x / ACT_LENGTH))?.gaps ?? [];
    return gaps.some((gap) => x > gap.x0 - margin && x < gap.x1 + margin);
}

// Independent replay of the guaranteed line (Simulation.step / jump order):
// hold from `x0` at the travel floor under the worst headwind, release at `release`.
function guaranteedLine(level: SeededLevel, x0: number, release: number, profile = FLOW) {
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

function* arc(launch: { x: number; y: number; vx: number; vy: number }, profile = FLOW, steps = 1200) {
    let { x, y, vy, vx: v } = launch;
    for (let i = 0; i < steps; i++) {
        v = nextTravelSpeed(v, 0, false, DT, false, profile);
        x += v * DT;
        vy -= airGravity(v) * DT;
        y += vy * DT;
        yield { x, y, vy };
    }
}

void test('seeded terrain: deterministic, order-independent, re-seedable; act 0 stays the authored intro', () => {
    for (const id of IDS) {
        const a = seededLevel(raw[id], 4242),
            b = seededLevel(raw[id], 4242),
            other = seededLevel(raw[id], 4243);
        for (let act = 40; act >= 0; act--) actLayout(b, act); // reverse build order
        let differs = false;
        for (let act = 0; act <= 40; act++) {
            assert.equal(JSON.stringify(actLayout(a, act)), JSON.stringify(actLayout(b, act)), `${id} act ${act}`);
            assert.ok(Object.isFrozen(actLayout(a, act)) && Object.isFrozen(actLayout(a, act).phrases));
        }
        for (let x = 0; x < 40 * ACT_LENGTH; x += 3.7) {
            assert.equal(terrainHeight(a, x), terrainHeight(b, x), `${id} at ${x}`);
            if (x > ACT_LENGTH + 20 && terrainHeight(a, x) !== terrainHeight(other, x)) differs = true;
        }
        assert.ok(differs, `${id}: another seed gives another land`);
        // Cache eviction (64 acts) rebuilds identically.
        const before = JSON.stringify(actLayout(a, 5));
        for (let act = 70; act < 200; act++) actLayout(a, act);
        assert.equal(JSON.stringify(actLayout(a, 5)), before);
        // Re-seeding a seeded level starts from its authored base.
        const again = seededLevel(a, 4242);
        assert.equal(again.base, raw[id]);
        assert.equal(terrainHeight(again, 3000.5), terrainHeight(a, 3000.5));
        // Act 0: the authored profile (outside the C1-fixed lap blend), fork 62–174, authored relics.
        const blendStart = Math.min((raw[id].terrain.at(-1) as TerrainPoint).x - 8, raw[id].length - 8);
        for (let x = 0; x < ACT_LENGTH; x += 0.5) {
            if (x % raw[id].length <= blendStart)
                assert.equal(terrainHeight(a, x), terrainHeight(raw[id], x), `${id} intro ${x}`);
        }
        const intro = actLayout(a, 0);
        assert.ok(intro.fork);
        assert.deepEqual(
            [intro.fork.start, intro.fork.end, intro.relics, intro.gaps.length, intro.rocks.length],
            [62, 174, null, 0, 0]
        );
        assert.equal(actLayout(a, 3).procedural, true);
        // Modes: unknown mode → libre; the plain level keeps the historical path.
        assert.equal(seededLevel(raw[id], 1, 'nope').mode, 'libre');
        assert.equal(actLayout(raw[id], 3).procedural, false);
    }
});

void test('seeded terrain: continuous and C1 at every knot, act and chunk seam over 20 km (all biomes, modes, seeds)', () => {
    let knotsChecked = 0,
        worstSlope = 0;
    for (const id of IDS) {
        for (const mode of MODES) {
            for (const seed of SEEDS) {
                const level = seededLevel(raw[id], seed, mode),
                    h: Surface = (x) => terrainHeight(level, x);
                const e = 1e-5;
                for (let act = 1; act < ACTS; act++) {
                    const knots = level.plan.knots(act);
                    assert.ok(knots);
                    assert.equal(knots[0], act * ACT_LENGTH);
                    assert.equal(knots.at(-3), (act + 1) * ACT_LENGTH);
                    for (let i = 0; i < knots.length; i += 3) {
                        const x: number = knots[i];
                        if (i > 0) assert.ok(x > knots[i - 3] + 0.05, `${id} ${mode} act ${act}: knots increase`);
                        const left = h(x - e),
                            mid = h(x),
                            right = h(x + e);
                        assert.ok(Math.abs(mid - knots[i + 1]) < 1e-9, 'height on the knot');
                        assert.ok(Math.abs(right - left) < 1e-3, `${id} ${mode} ${seed}: C0 at ${x}`);
                        const dL = (mid - left) / e,
                            dR = (right - mid) / e;
                        assert.ok(
                            Math.abs(dL - dR) < 0.02,
                            `${id} ${mode} ${seed}: C1 at ${x} (${dL.toFixed(4)} vs ${dR.toFixed(4)})`
                        );
                        knotsChecked++;
                    }
                }
                // Act 1 joins the authored intro with its own height and slope.
                const x1 = ACT_LENGTH;
                assert.ok(Math.abs(h(x1 - 1e-7) - h(x1)) < 1e-5);
                assert.ok(
                    Math.abs((h(x1) - h(x1 - e)) / e - (h(x1 + e) - h(x1)) / e) < 0.02,
                    `${id} ${mode}: intro seam slope`
                );
                // Chunk seams: the same function on both sides of every 48 u boundary.
                for (let c = 1; c * 48 < ACTS * ACT_LENGTH; c++) {
                    const x = c * 48;
                    if (inVoid(level, x, 0.5)) continue;
                    assert.ok(Math.abs(h(x - 1e-6) - h(x + 1e-6)) < 1e-4, `${id} chunk seam ${x}`);
                }
                // Dense sweep outside voids: moderate slope, no jumps.
                for (let x = 0; x < ACTS * ACT_LENGTH; x += 0.2) {
                    if (inVoid(level, x, 0.6)) continue;
                    const slope = Math.abs(slopeOf(h, x));
                    worstSlope = Math.max(worstSlope, slope);
                    assert.ok(slope <= 1.15, `${id} ${mode} ${seed}: slope ${slope.toFixed(3)} at ${x}`);
                    assert.ok(Math.abs(h(x + 0.2) - h(x)) <= 0.25, `${id} ${mode}: jump at ${x}`);
                }
            }
        }
    }
    assert.ok(knotsChecked > 50000, `knots checked ${knotsChecked}`);
    assert.ok(worstSlope > 0.5, 'the sweep sees real relief');
});

void test('seeded terrain: heights stay bounded (shadows / parallax) and biomes keep their character', () => {
    const stats = {} as Record<(typeof ORIGINAL)[number], { slope: number; steps: number }>;
    for (const id of ORIGINAL) {
        let low = Infinity,
            high = -Infinity,
            slopeSum = 0,
            n = 0,
            steps = 0;
        for (const seed of SEEDS) {
            const level = seededLevel(raw[id], seed),
                h: Surface = (x) => terrainHeight(level, x);
            for (let x = 0; x < 60 * ACT_LENGTH; x += 0.5) {
                if (inVoid(level, x)) continue;
                low = Math.min(low, h(x));
                high = Math.max(high, h(x));
                slopeSum += Math.abs(slopeOf(h, x));
                n++;
            }
            for (let act = 1; act < 60; act++)
                steps += actLayout(level, act).phrases.filter((p) => p.type === 'step').length;
        }
        assert.ok(low > -16 && high < 10, `${id}: height range ${low.toFixed(1)}..${high.toFixed(1)}`);
        stats[id] = { slope: slopeSum / n, steps };
    }
    // Canyon steeper than the oasis; terraces (steps) are a ruins / canyon signature.
    assert.ok(stats['les-falaises-roses'].slope > stats['jardins-du-ciel'].slope * 1.2, JSON.stringify(stats));
    assert.ok(stats['arches-de-lune'].steps > stats['jardins-du-ciel'].steps * 2, JSON.stringify(stats));
    assert.ok(stats['les-falaises-roses'].steps > stats['aube-des-dunes'].steps, JSON.stringify(stats));
});

void test('chasms: every generated gap is cleared by a rider holding from the floor through the approach', () => {
    let gaps = 0,
        widest = 0;
    for (const id of IDS) {
        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 4242, 0xdeadbeef]) {
            const level = seededLevel(raw[id], seed, 'libre'),
                ground: Surface = (x) => terrainHeight(level, x);
            for (let act = 0; act < ACTS; act++) {
                const layout = actLayout(level, act);
                for (const gap of layout.gaps) {
                    gaps++;
                    widest = Math.max(widest, gap.width);
                    const label = `${id} seed ${seed} act ${act} gap ${gap.x0}–${gap.x1}`;
                    assert.ok(gap.width >= T.GAP_MIN && gap.width <= T.GAP_MAX + 1e-9, label);
                    assert.ok(gap.width <= T.GAP_SAFETY * gap.reach + 1e-9, `${label}: margin`);
                    assert.ok(
                        act >= 2 && gap.x0 - act * ACT_LENGTH >= 24 && gap.x1 - act * ACT_LENGTH <= 216,
                        `${label}: calm start, seams`
                    );
                    assert.ok(
                        !layout.fork || gap.x0 > layout.fork.end || gap.x1 < layout.fork.start - 34,
                        `${label}: never under a fork`
                    );
                    assert.ok(
                        !layout.rocks.some((rock) => rock.x1 > gap.start && rock.x0 < gap.x1 + 30),
                        `${label}: free approach`
                    );
                    // Edges are readable: the pit is deep, the far lip is a crest.
                    assert.ok(ground((gap.x0 + gap.x1) / 2) < gap.lipY0 - 5, `${label}: visible pit`);
                    assert.ok(Math.abs(slopeOf(ground, gap.x1 + 0.3)) < 0.6, `${label}: far lip`);
                    const launch = guaranteedLine(level, gap.start, gap.x0 - T.RELEASE_EARLY);
                    let cleared = false;
                    for (const point of arc(launch)) {
                        if (point.x > gap.x0 && point.x < gap.x1) {
                            assert.ok(
                                point.y > ground(point.x) + FOOT,
                                `${label}: the line touches the pit at ${point.x.toFixed(2)}`
                            );
                        }
                        if (point.x >= gap.x1 + T.GAP_LAND_MARGIN) {
                            assert.ok(
                                point.y - FOOT >= gap.lipY1 + T.GAP_CLEAR_MARGIN - 1e-6,
                                `${label}: short by ${(gap.lipY1 + T.GAP_CLEAR_MARGIN - point.y + FOOT).toFixed(2)}`
                            );
                            cleared = true;
                            break;
                        }
                    }
                    assert.ok(cleared, `${label}: cleared`);
                }
            }
        }
    }
    assert.ok(gaps > 300, `gaps checked: ${gaps}`);
    assert.ok(widest > 10, `widest gap ${widest}`);
});

// --- runtime harness (real Simulation.step) ---
function makeRun(level: JourneyLevel, mode: RunMode = 'libre', sequence: JourneyState['sequence'] = null) {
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
function place(state: JourneyState, x: number, speed: number) {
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

void test('chasms (runtime): a holder releasing at the lip clears; a passive rider falls, wipes out and respawns past the gap', () => {
    let cleared = 0,
        fell = 0;
    for (const id of ORIGINAL) {
        const level = seededLevel(raw[id], 7);
        const gaps = [];
        for (let act = 2; act < 40 && gaps.length < 6; act++) gaps.push(...actLayout(level, act).gaps);
        assert.ok(gaps.length >= 3, `${id}: gaps to test`);
        for (const gap of gaps) {
            // Holder: press from the approach start at the floor, release .5 u before the lip.
            const holder = makeRun(level);
            place(holder, gap.start, FLOW.floor);
            holder.obstacleCursor = Infinity;
            holder.pressed = true;
            let released = false;
            for (let i = 0; i < 4000 && holder.x < gap.x1 + 12; i++) {
                if (!released && holder.x >= gap.x0 - T.RELEASE_EARLY) {
                    holder.pressed = false;
                    jump(holder);
                    released = true;
                }
                step(holder, DT);
                assert.ok(holder.speed >= FLOW.floor && holder.speed <= FLOW.cap + 1e-9);
            }
            assert.ok(released && holder.x >= gap.x1 + 12, `${id} gap ${gap.x0}: run completed`);
            assert.equal(holder.chasmFalls, 0, `${id} gap ${gap.x0}: the holder clears`);
            cleared++;
            // Passive rider at the floor: rolls off the lip and (for a real gap) falls.
            if (gap.width < 8) continue;
            const passive = makeRun(level);
            place(passive, gap.x0 - 6, FLOW.floor);
            passive.obstacleCursor = Infinity;
            let respawn = null;
            for (let i = 0; i < 1200 && passive.x < gap.x1 + 10; i++) {
                const before = passive.chasmFalls,
                    speed = passive.speed;
                step(passive, DT);
                if (passive.chasmFalls > before) respawn = { x: passive.x, speed, after: passive.speed };
                assert.ok(
                    !(passive.x > gap.x0 && passive.x < gap.x1 && passive.grounded),
                    'never grounded over the void'
                );
            }
            assert.ok(respawn, `${id} gap ${gap.x0} (${gap.width} u): the passive rider falls`);
            assert.ok(Math.abs(respawn.x - (gap.x1 + HAZARD.respawnAfter)) < 1e-9, 'respawn just after the gap');
            // V6: inside the forgiving opening (HAZARD.softUntil) the fall keeps more speed.
            const keep = respawn.x < HAZARD.softUntil ? HAZARD.softChasmKeep : HAZARD.chasmKeep;
            assert.ok(respawn.after <= Math.max(FLOW.floor, respawn.speed * keep) + 1e-9, 'heavy speed loss');
            const wipeout = passive.events_.find(([type, p]) => type === 'wipeout' && p.cause === 'chasm');
            assert.ok(wipeout, 'wipeout event with its cause');
            assert.ok(passive.wipeout > 0 || passive.x > respawn.x, 'tumble');
            fell++;
        }
    }
    assert.ok(cleared >= 12 && fell >= 2, `cleared ${cleared}, fell ${fell}`);
});

void test('obstacles: readable ground, never on landing zones, near chasms or the fork approach; tap-clearable', () => {
    let rocks = 0,
        pillars = 0;
    for (const id of IDS) {
        for (const seed of SEEDS) {
            const level = seededLevel(raw[id], seed, 'libre'),
                ground: Surface = (x) => terrainHeight(level, x);
            for (let act = 0; act < ACTS; act++) {
                const layout = actLayout(level, act),
                    base = act * ACT_LENGTH;
                if (act < 2) assert.equal(layout.rocks.length, 0, 'calm first 400 m');
                const lands = layout.phrases.filter((p) => p.land !== undefined && p.type !== 'chasm');
                for (let i = 0; i < layout.rocks.length; i++) {
                    const rock = layout.rocks[i],
                        label = `${id} ${seed} act ${act} ${rock.kind} ${rock.x}`;
                    if (rock.kind === 'pillar') pillars++;
                    else rocks++;
                    if (i > 0)
                        assert.ok(
                            rock.x - layout.rocks[i - 1].x >= 36 && rock.id > layout.rocks[i - 1].id,
                            `${label}: spacing`
                        );
                    assert.ok(rock.x - base >= 24 && rock.x - base <= 216, `${label}: act seams`);
                    for (const phrase of lands) {
                        const from = phrase.lip ?? phrase.edge;
                        assert.ok(
                            rock.x1 + 2 < from || rock.x0 - 2 > phrase.land,
                            `${label}: on the landing of ${phrase.type} ${from}–${phrase.land}`
                        );
                    }
                    for (const gap of layout.gaps)
                        assert.ok(rock.x1 < gap.x0 - 40 || rock.x0 > gap.x1 + 30, `${label}: near a chasm`);
                    if (layout.fork)
                        assert.ok(
                            rock.x1 < layout.fork.start - 44 || rock.x0 > layout.fork.start + layout.fork.ramp + 6,
                            `${label}: fork approach`
                        );
                    for (let x = rock.x0 - 1; x <= rock.x1 + 1; x += 0.25)
                        assert.ok(Math.abs(slopeOf(ground, x)) <= T.ROCK_MAX_SLOPE + 1e-9, `${label}: slope`);
                    assert.ok(
                        rock.height >= 0.7 && rock.height <= 1.2 && rock.top >= ground(rock.x) + rock.height - 1e-9
                    );
                    // A tap (rock) or a half charge (pillar) at the floor clears it from some take-off 1–5 u before it.
                    let clearable = false;
                    const charge = rock.kind === 'pillar' ? 0.5 : 0;
                    for (let d = 1; d <= 5 && !clearable; d += 0.25) {
                        const x0 = rock.x0 - d,
                            slope = slopeOf(ground, x0),
                            v = FLOW.floor;
                        const vy = launchVelocity(
                            v,
                            slope,
                            charge,
                            launchAheadSlope((at) => slopeOf(ground, at), x0, launchSpeed(v, charge))
                        );
                        let ok = true;
                        for (const p of arc({ x: x0, y: ground(x0) + FOOT, vx: launchSpeed(v, charge), vy })) {
                            const half = (rock.width * HAZARD.hitbox) / 2;
                            if (
                                p.x >= rock.x - half &&
                                p.x <= rock.x + half &&
                                p.y - FOOT < rock.top - HAZARD.clearTolerance
                            ) {
                                ok = false;
                                break;
                            }
                            if (p.x > rock.x1) break;
                        }
                        clearable = ok;
                    }
                    assert.ok(clearable, `${label}: tap-clearable at the floor`);
                }
            }
            // Voyage: gentle (≤ 1 small rock per act, before its seam zone); Zen: none.
            const voyage = seededLevel(raw[id], seed, 'voyage'),
                zen = seededLevel(raw[id], seed, 'zen');
            for (let act = 0; act < ACTS; act++) {
                const v = actLayout(voyage, act);
                assert.ok(
                    v.rocks.length <= 1 && v.gaps.length === 0 && (v.fork?.gaps.length ?? 0) === 0 && v.fork,
                    `${id} voyage act ${act}`
                );
                for (const rock of v.rocks)
                    assert.ok(rock.height <= 0.6 && rock.x - act * ACT_LENGTH <= 180 && rock.kind === 'rock');
                const z = actLayout(zen, act);
                assert.ok(
                    z.rocks.length === 0 && z.gaps.length === 0 && (z.fork?.gaps.length ?? 0) === 0 && z.tier === 0
                );
            }
        }
    }
    assert.ok(rocks > 200 && pillars > 20, `rocks ${rocks}, pillars ${pillars}`);
    assert.equal(DEFAULT_FEATURES.obstacles, true, 'the obstacles flag ships with V2');
});

void test('obstacles (runtime): riding into one is a wipeout (Libre) or a stumble (Voyage); jumping it emits obstacle:clear', () => {
    const findRock = (level: SeededLevel, from = 0, to = Infinity) => {
        for (let act = 2; act < 60; act++) {
            for (const rock of actLayout(level, act).rocks)
                if (rock.kind === 'rock' && rock.x0 >= from && rock.x1 < to) return rock;
        }
        return null;
    };
    const libre = seededLevel(raw['aube-des-dunes'], 11);
    // V6: past the forgiving opening (HAZARD.softUntil) a Libre rock is a wipeout.
    const rock = findRock(libre, HAZARD.softUntil);
    assert.ok(rock);
    // Grounded into it: hit.
    const hit = makeRun(libre);
    place(hit, rock.x0 - 3, 14);
    hit.obstacleCursor = rock.id - 1;
    let hitSpeed: { before: number; after: number } | null = null;
    for (let i = 0; i < 120 && hit.x < rock.x1 + 2; i++) {
        const before = hit.speed;
        step(hit, DT);
        if (hitSpeed === null && hit.obstacleHits) hitSpeed = { before, after: hit.speed };
    }
    const types = hit.events_.map(([type]) => type);
    assert.ok(types.includes('obstacle:hit') && types.includes('wipeout'), types.join(','));
    assert.ok(types.indexOf('wipeout') < types.indexOf('obstacle:hit'), 'STEP_ORDER: wipeout before obstacle:hit');
    const wipeoutEvent = hit.events_.find(([type]) => type === 'wipeout');
    assert.ok(wipeoutEvent);
    assert.equal(wipeoutEvent[1].cause, rock.kind);
    assert.ok(
        hitSpeed && hitSpeed.after <= Math.max(FLOW.floor, hitSpeed.before * HAZARD.rockKeep) + 0.05 && hit.wipeout > 0,
        JSON.stringify(hitSpeed)
    );
    assert.equal(hit.obstacleClears, 0);
    // Airborne above it: cleared by a jump.
    const over = makeRun(libre);
    place(over, rock.x0 - 2.5, 12);
    over.obstacleCursor = rock.id - 1;
    jump(over);
    for (let i = 0; i < 240 && over.x < rock.x1 + 2; i++) step(over, DT);
    const clear = over.events_.find(([type]) => type === 'obstacle:clear');
    assert.ok(clear, 'obstacle:clear');
    assert.deepEqual([clear[1].kind, clear[1].method], [rock.kind, 'jump']);
    assert.equal(over.obstacleHits, 0);
    // Voyage: a stumble keeps the chain and emits no wipeout.
    const voyageLevel = seededLevel(raw['aube-des-dunes'], 11, 'voyage');
    const soft = findRock(voyageLevel);
    assert.ok(soft);
    const stumble = makeRun(voyageLevel, 'voyage');
    place(stumble, soft.x0 - 3, 14);
    stumble.obstacleCursor = soft.id - 1;
    let stumbleSpeed: { speed: number; after: number } | null = null;
    for (let i = 0; i < 120 && stumble.x < soft.x1 + 2; i++) {
        const speed = stumble.speed;
        step(stumble, DT);
        if (stumbleSpeed === null && stumble.obstacleHits) stumbleSpeed = { speed, after: stumble.speed };
    }
    const soft_types = stumble.events_.map(([type]) => type);
    assert.ok(soft_types.includes('obstacle:hit') && !soft_types.includes('wipeout'), soft_types.join(','));
    assert.ok(stumbleSpeed);
    assert.ok(
        stumbleSpeed.after >= VOYAGE_FLOW.floor && stumbleSpeed.after <= stumbleSpeed.speed * HAZARD.stumbleKeep + 0.05
    );
    assert.ok(stumble.wipeout > 0 && stumble.wipeout <= HAZARD.stumble);
    // V6 (ISS-042): an early Libre rock (x < HAZARD.softUntil) is a stumble too,
    // but the live chain is lost and the storm surges like a hard landing.
    let early_hits = 0;
    for (const seed of [11, 2026, 7]) {
        const level = seededLevel(raw['aube-des-dunes'], seed);
        const early = findRock(level, 0, HAZARD.softUntil);
        if (!early) continue;
        early_hits++;
        const run = makeRun(level);
        place(run, early.x0 - 3, 20);
        run.obstacleCursor = early.id - 1;
        run.combo.links = 3;
        run.combo.tricks = 1;
        run.combo.pending = 500;
        run.combo.grace = 5;
        assert.ok(run.storm);
        const surged = run.storm.surged;
        let speeds: { speed: number; after: number } | null = null;
        for (let i = 0; i < 120 && run.x < early.x1 + 2; i++) {
            const speed = run.speed;
            step(run, DT);
            if (speeds === null && run.obstacleHits) speeds = { speed, after: run.speed };
        }
        const eventTypes = run.events_.map(([type]) => type);
        assert.ok(
            eventTypes.includes('obstacle:hit') && !eventTypes.includes('wipeout'),
            `seed ${seed}: ${eventTypes.join(',')}`
        );
        assert.ok(
            eventTypes.indexOf('combo:lost') >= 0 &&
                eventTypes.indexOf('combo:lost') < eventTypes.indexOf('obstacle:hit'),
            'chain lost, STEP_ORDER'
        );
        assert.equal(run.combo.links, 0);
        assert.ok(speeds);
        assert.ok(Math.abs(speeds.after - speeds.speed * HAZARD.softKeep) < 0.05, JSON.stringify(speeds));
        assert.ok(speeds.after > 15, 'a rock at the start never drops the rider to the floor');
        assert.ok(run.wipeout > 0 && run.wipeout <= HAZARD.stumble);
        assert.ok(run.storm.surged > surged, 'the storm surges');
    }
    assert.equal(early_hits, 3, 'an early rock on every seed');
});

void test('difficulty: calm first 400 m, monotonic ramp to expert over ~5 km, level difficulty as an offset, density grows', () => {
    for (const id of ORIGINAL) {
        const level = seededLevel(raw[id], 3);
        let previous = -1;
        for (let act = 0; act < ACTS; act++) {
            const d = actLayout(level, act).difficulty;
            assert.ok(d >= previous - 1e-12 && d <= 1, `${id} act ${act}: ${d}`);
            previous = d;
        }
        assert.equal(difficultyTier(level, 100), 0);
        assert.equal(difficultyTier(level, 390), 0);
        assert.ok(difficultyTier(level, 600) >= 1);
        assert.equal(difficultyTier(level, 6000), 4);
        assert.equal(DIFFICULTY_TIERS[difficultyTier(level, 6000)], 'expert');
        assert.equal(W.actLayout(level, Math.floor(8000 / W.ACT_LENGTH))?.difficulty, 1, 'plateau');
    }
    assert.ok(
        actLayout(seededLevel(raw['arches-de-lune'], 3), 2).difficulty >
            actLayout(seededLevel(raw['aube-des-dunes'], 3), 2).difficulty,
        'difficulty 4 starts ahead of difficulty 1'
    );
    // Density and relief grow with distance (averaged over seeds).
    for (const id of ORIGINAL) {
        const early = { hazards: 0, width: 0, gaps: 0, acts: 0 },
            late = { hazards: 0, width: 0, gaps: 0, acts: 0 };
        for (let seed = 1; seed <= 12; seed++) {
            const level = seededLevel(raw[id], seed);
            for (let act = 2; act < 60; act++) {
                const bucket = act < 10 ? early : act >= 24 ? late : null;
                if (!bucket) continue;
                const layout = actLayout(level, act);
                bucket.acts++;
                bucket.hazards += layout.gaps.length + layout.rocks.length + (layout.fork?.gaps.length ?? 0);
                bucket.gaps += layout.gaps.length;
                bucket.width += layout.gaps.reduce((sum, gap) => sum + gap.width, 0);
            }
        }
        assert.ok(
            late.hazards / late.acts > (1.25 * early.hazards) / early.acts,
            `${id}: ${JSON.stringify({ early, late })}`
        );
        assert.ok(late.gaps / late.acts > (1.5 * early.gaps) / early.acts, `${id}: more chasms later`);
        assert.ok(
            late.width / Math.max(1, late.gaps) > early.width / Math.max(1, early.gaps),
            `${id}: wider gaps later`
        );
    }
    // Voyage stays gentle, Zen calm.
    const voyage = seededLevel(raw['les-falaises-roses'], 3, 'voyage'),
        zen = seededLevel(raw['les-falaises-roses'], 3, 'zen');
    for (let act = 0; act < 30; act++) {
        assert.ok(actLayout(voyage, act).tier <= 2 && actLayout(voyage, act).difficulty <= 0.4);
        assert.equal(actLayout(zen, act).tier, 0);
    }
});

void test('forks: position and length vary per act, some Libre acts have none (never two in a row); decks break at gaps', () => {
    for (const id of ORIGINAL) {
        for (const seed of SEEDS) {
            const level = seededLevel(raw[id], seed);
            const starts = new Set(),
                lengths = new Set();
            let none = 0;
            for (let act = 0; act < ACTS; act++) {
                const fork = forkOfAct(level, act),
                    base = act * ACT_LENGTH;
                if (!fork) {
                    none++;
                    assert.ok(act >= 2, `${id}: act ${act} keeps its fork`);
                    assert.ok(forkOfAct(level, act - 1), `${id}: two acts without a fork (${act})`);
                    assert.equal(skywayHeight(level, base + 120, 0), null);
                    assert.equal(forkAt(level, base + 100), null);
                    continue;
                }
                starts.add(fork.start - base);
                lengths.add(fork.end - fork.start);
                assert.ok(
                    fork.start - base >= 56 && fork.end - base <= 184 && fork.end - fork.start >= 84,
                    `${id} act ${act} fork`
                );
                assert.equal(fork.ramp, 24);
                // The deck meets the ground at both ends, rises in between, breaks at its gaps.
                const g: Surface = (x) => terrainHeight(level, x);
                assert.ok(Math.abs(num(skywayHeight(level, fork.start, g(fork.start))) - g(fork.start)) < 1e-9);
                assert.equal(skywayHeight(level, fork.end, g(fork.end)), null);
                assert.ok(
                    num(skywayHeight(level, fork.start + fork.ramp + 1, g(fork.start + fork.ramp + 1))) >
                        g(fork.start + fork.ramp + 1) + 2.5
                );
                assert.ok(skywayEntrance(level, fork.start + 0.2, g(fork.start + 0.2) + FOOT, g(fork.start + 0.2)));
                for (const gap of fork.gaps) {
                    const mid = (gap.x0 + gap.x1) / 2;
                    assert.equal(skywayHeight(level, mid, g(mid)), null, 'no deck in a deck gap');
                    assert.ok(num(skywayProfileHeight(level, mid, g(mid))) > g(mid) + 2, 'the profile spans it');
                    assert.ok(gap.x0 >= fork.start + fork.ramp + 8 - 1e-9 && gap.x1 <= fork.end - fork.ramp - 8 + 1e-9);
                    assert.ok(gap.x1 - gap.x0 <= 7.3, 'a floor-speed full charge clears a deck gap');
                    // Arriving from over the gap onto its far edge lands (no one-step tunnel).
                    const x = gap.x1 + 0.1,
                        previousX = gap.x1 - 0.2;
                    const deck = num(skywayHeight(level, x, g(x))),
                        previous = num(skywayProfileHeight(level, previousX, g(previousX)));
                    assert.equal(
                        landingRoute(level, x, previous + 0.5, deck + 0.4, -3, g(x), {
                            previousX,
                            previousGroundHeight: g(previousX),
                        }),
                        'skyway'
                    );
                }
            }
            assert.ok(
                starts.size >= 10 && lengths.size >= 10,
                `${id} ${seed}: ${starts.size} starts, ${lengths.size} lengths`
            );
            assert.ok(none >= 3 && none <= ACTS * 0.3, `${id} ${seed}: ${none} acts without a fork`);
        }
        // Voyage: always a fork, ending by 174 (story crest memories follow it).
        const voyage = seededLevel(raw[id], 9, 'voyage');
        for (let act = 0; act < ACTS; act++) {
            const fork = forkOfAct(voyage, act);
            assert.ok(fork && fork.end - act * ACT_LENGTH <= 174 && fork.gaps.length === 0);
        }
    }
});

void test('relics follow the generated line: crests ridden, arcs and gaps jumped, never on a rock', () => {
    let grounded = 0,
        jumped = 0;
    for (const id of IDS) {
        for (const seed of SEEDS) {
            const level = seededLevel(raw[id], seed),
                ground: Surface = (x) => terrainHeight(level, x);
            for (let act = 1; act < 50; act++) {
                const layout = actLayout(level, act);
                assert.ok(layout.relics.length <= 8);
                const ids = new Set(layout.relics.map((relic) => relic.id));
                assert.equal(ids.size, layout.relics.length);
                for (const relic of layout.relics) {
                    const label = `${id} ${seed} act ${act} ${relic.kind} ${relic.x}`;
                    const lift = relic.y - (ground(relic.x) + FOOT);
                    assert.ok(!layout.rocks.some((rock) => Math.abs(rock.x - relic.x) < 5), `${label}: rock`);
                    const underDeck = layout.fork && relic.x >= layout.fork.start && relic.x < layout.fork.end;
                    assert.equal(relic.route, underDeck ? 'ground' : null, label);
                    if (relic.kind === 'crest' || relic.kind === 'ground') {
                        assert.ok(lift >= 0 && lift <= 1.25, `${label}: grounded collection (${lift.toFixed(2)})`);
                        grounded++;
                        continue;
                    }
                    assert.ok(lift > 1.25 + 0.4, `${label}: riding misses it (${lift.toFixed(2)})`);
                    // On the guaranteed line: the gap's, or the kicker / table's release before it.
                    let launch;
                    if (relic.kind === 'gap') {
                        const gap = layout.gaps.find((g) => relic.x > g.x0 && relic.x < g.x1);
                        assert.ok(gap, label);
                        launch = guaranteedLine(level, gap.start, gap.x0 - T.RELEASE_EARLY);
                    } else {
                        const phrase = layout.phrases
                            .filter((p) => (p.type === 'kicker' || p.type === 'table') && p.lip < relic.x)
                            .sort((a, b) => b.lip - a.lip)[0];
                        assert.ok(phrase, label);
                        launch = guaranteedLine(level, phrase.x0, phrase.lip - 0.3);
                    }
                    let reached = false;
                    for (const p of arc(launch)) {
                        if (Math.abs(p.x - relic.x) <= 0.7 && Math.abs(p.y - relic.y) <= 1.25) {
                            reached = true;
                            break;
                        }
                        if (p.x > relic.x + 1) break;
                    }
                    assert.ok(reached, `${label}: reachable on its line`);
                    jumped++;
                }
            }
        }
    }
    assert.ok(grounded > 500 && jumped > 150, `grounded ${grounded}, jumped ${jumped}`);
});

void test('features on seeded terrain: rails on compatible ground clear of hazards, thermals over chasms, demands apart', () => {
    let rails = 0,
        thermals = 0,
        gapThermals = 0;
    for (const id of ORIGINAL) {
        for (const seed of SEEDS) {
            const level = seededLevel(raw[id], seed);
            for (let act = 0; act < 60; act++) {
                const features = F.actFeatures(level, act),
                    layout = actLayout(level, act),
                    base = act * ACT_LENGTH;
                assert.equal(F.actFeatures(level, act), features, 'cached');
                if (act === 0) assert.deepEqual(features, { rails: [], thermals: [] });
                const demands = [];
                for (const rail of features.rails) {
                    rails++;
                    assert.ok(rail.x0 - base >= 8 && rail.x1 - base <= 232, `${id} act ${act}: rail seams`);
                    // (A deck parapet may pass above a lower-line rock.)
                    if (rail.route === 'ground') {
                        for (const rock of layout.rocks)
                            assert.ok(rail.x1 < rock.x0 - 2 || rail.x0 > rock.x1 + 2, 'rail over a rock');
                    }
                    for (const gap of layout.gaps) assert.ok(rail.x1 < gap.x0 || rail.x0 > gap.x1, 'rail over a chasm');
                    if (layout.fork) {
                        assert.ok(
                            rail.x1 < layout.fork.start - 6 || rail.x0 > layout.fork.start + layout.fork.ramp + 4,
                            'rail on the fork'
                        );
                        if (rail.route === 'skyway')
                            assert.ok(rail.x0 >= layout.fork.start + 38 && rail.x1 <= layout.fork.end - 28);
                    } else assert.equal(rail.route, 'ground');
                    for (let x = rail.x0; x <= rail.x1; x += 0.5) {
                        const ground = terrainHeight(level, x);
                        const surface = rail.route === 'skyway' ? skywayHeight(level, x, ground) : ground;
                        const clearance = F.railY(rail, x) - num(surface);
                        assert.ok(
                            clearance >= 0.7 && clearance <= 3.3,
                            `${id} act ${act} rail ${rail.id}: ${clearance.toFixed(2)}`
                        );
                    }
                    if (rail.route === 'ground' && rail.id % 8 !== 1) demands.push(rail.x0);
                }
                for (const thermal of features.thermals) {
                    thermals++;
                    assert.ok(thermal.x0 - base >= 8 && thermal.x1 - base <= 232);
                    if (layout.fork)
                        assert.ok(
                            thermal.x1 < layout.fork.start || thermal.x0 > layout.fork.end,
                            'no deck above a thermal'
                        );
                    if (thermal.gap) {
                        gapThermals++;
                        const gap = layout.gaps.find((g) => thermal.center > g.x0 && thermal.center < g.x1);
                        assert.ok(
                            gap && Math.abs(thermal.top - Math.max(gap.lipY0, gap.lipY1) - F.THERMAL_HEIGHT) < 1e-9
                        );
                    }
                    demands.push(thermal.x0);
                }
                demands.sort((a, b) => a - b);
                for (let i = 1; i < demands.length; i++)
                    assert.ok(demands[i] - demands[i - 1] >= 40, `${id} act ${act}: demands apart`);
            }
        }
    }
    assert.ok(
        rails > 300 && thermals > 100 && gapThermals > 20,
        `rails ${rails}, thermals ${thermals}, over chasms ${gapThermals}`
    );
});

void test('Voyage on fixed chapter seeds: stable, continuous, gentle; every memory reachable on its line', () => {
    const levels = new Map(IDS.map((id) => [id, raw[id]]));
    const voyage = createSequence(segmentsFromChapters(CHAPTERS, 0), levels);
    const again = createSequence(segmentsFromChapters(CHAPTERS, 0), levels);
    const fromThird = createSequence(segmentsFromChapters(CHAPTERS, 2), levels);
    assert.ok(voyage.segments.every((segment) => segment.level.plan && segment.level.mode === 'voyage'));
    for (let x = 0; x < voyage.length; x += 5.3) assert.equal(voyage.terrainHeight(x), again.terrainHeight(x));
    const third = voyage.segments[2];
    for (let local = 0; local < third.end - third.start - TRANSITION_HALF; local += 3.1) {
        if (local < TRANSITION_HALF) continue;
        assert.ok(Math.abs(fromThird.terrainHeight(local) - voyage.terrainHeight(third.start + local)) < 1e-9);
    }
    assert.equal(
        createSequence(segmentsFromChapters(CHAPTERS, 0, { procedural: false }), levels).segments[0].level,
        raw[LEVEL_IDS.dunes]
    );
    // Layout queries through the sequence are the segment level's, shifted.
    for (let act = 0; act < voyage.length / ACT_LENGTH; act++) {
        const segment = voyage.segmentOfAct(act),
            inner = actLayout(segment.level, act - segment.startAct),
            outer = actLayout(voyage, act);
        assert.ok(outer.fork && inner.fork);
        assert.equal(outer.fork.start, inner.fork.start + segment.start);
        assert.equal(outer.rocks.length, inner.rocks.length);
        for (let i = 0; i < outer.rocks.length; i++) assert.equal(outer.rocks[i].x, inner.rocks[i].x + segment.start);
        assert.equal(outer.gaps.length, 0, 'no chasm in Voyage');
    }
    const world = {
        ground: (x: number) => voyage.terrainHeight(x),
        deck: (x: number) => skywayHeight(voyage, x, voyage.terrainHeight(x)),
        features: (act: number) => F.actFeatures(voyage, act),
        fork: (act: number) => forkOfAct(voyage, act),
    };
    const entries = S.voyageChapters([...voyage.segments], CHAPTERS, 'ch1');
    const story = S.buildStory(entries, world);
    assert.equal(story.memories.length, 15);
    const hop = (memory: PlacedMemory, surface: Surface, speed: number, charge: number, route: string | null) => {
        for (let x0 = memory.x - 30; x0 < memory.x - 1; x0 += 0.25) {
            const slope = slopeOf(surface, x0),
                vy = launchVelocity(speed, slope, charge),
                v = launchSpeed(speed, charge);
            const y0 = surface(x0) + FOOT;
            for (let x = memory.x - S.MEMORY_REACH_X; x <= memory.x + S.MEMORY_REACH_X; x += 0.05) {
                const t = (x - x0) / v;
                if (t > 0 && S.memoryReach(memory, x, y0 + vy * t - 10 * t * t, route)) return true;
            }
        }
        return false;
    };
    const kinds = new Set();
    for (const memory of story.memories) {
        kinds.add(memory.kind);
        const ground = world.ground(memory.x);
        assert.equal(S.memoryReach(memory, memory.x, ground + FOOT, 'ground'), false, `${memory.id}: riding misses`);
        if (memory.kind === 'skyway') {
            const deck: Surface = (x) => world.deck(x) ?? world.ground(x);
            assert.equal(S.memoryReach(memory, memory.x, deck(memory.x) + FOOT, 'skyway'), false);
            assert.ok(hop(memory, deck, 11, 0, 'skyway'), `${memory.id}: deck hop`);
        } else if (memory.kind === 'crest') {
            assert.ok(S.chargedReach(world.ground, memory, 11), `${memory.id}: charged jump`);
            assert.equal(S.chargedReach(world.ground, memory, 11, 0), false, `${memory.id}: tap misses`);
        } else if (memory.kind === 'cadence') {
            const rail = F.actFeatures(voyage, memory.act).rails.find((r) => r.id === memory.railId);
            assert.ok(rail && S.memoryReach(memory, memory.x, S.cadenceArc(rail, memory.x), rail.route), memory.id);
        } else if (memory.kind === 'thermal') {
            const thermal = F.actFeatures(voyage, memory.act).thermals.find((t) => t.id === memory.thermalId);
            assert.ok(thermal);
            const line = S.wingLine(world, thermal, memory.x);
            assert.ok(line !== null && S.memoryReach(memory, memory.x, line, null), `${memory.id}: wing line`);
        }
    }
    assert.ok(kinds.size >= 3, [...kinds].join(','));
});

void test('no tunnelling on seeded terrain: honest landings at 13–40 u/s across knots, chunk and act seams', () => {
    let flights = 0,
        worst = 0;
    for (const id of ORIGINAL) {
        const level = seededLevel(raw[id], 4242),
            ground: Surface = (x) => terrainHeight(level, x);
        for (let x0 = 2 * ACT_LENGTH; x0 < 12 * ACT_LENGTH; x0 += 3.3) {
            if (inVoid(level, x0, 2)) continue;
            for (const speed of [13, 28, 40]) {
                for (const charge of [0, 1]) {
                    const slope = solidSlope(level, x0),
                        v = launchSpeed(speed, charge);
                    const launch = {
                        x: x0,
                        y: ground(x0) + FOOT,
                        vx: v,
                        vy: launchVelocity(
                            speed,
                            slope,
                            charge,
                            launchAheadSlope((at) => solidSlope(level, at), x0, v)
                        ),
                    };
                    // V1: climb × speed + 6 at most (≈ 54 at the cap); a void never adds to it.
                    assert.ok(launch.vy <= 1.1 * speed + 6, `${id} x0 ${x0}: sane launch ${launch.vy.toFixed(1)}`);
                    let previous = { x: x0, y: launch.y },
                        landed = false;
                    for (const p of arc(launch)) {
                        if (gapAt(level, p.x)) {
                            if (p.y <= ground(p.x) + FOOT) {
                                landed = true;
                                break;
                            } // a fall (runtime: respawn)
                            previous = p;
                            continue;
                        }
                        const lower = ground(p.x);
                        const route = landingRoute(level, p.x, previous.y, p.y, p.vy, lower, {
                            previousX: previous.x,
                            previousGroundHeight: ground(previous.x),
                        });
                        if (route) {
                            const contact = (route === 'skyway' ? num(skywayHeight(level, p.x, lower)) : lower) + FOOT;
                            const correction = contact - p.y;
                            const travel =
                                Math.abs(p.vy) * DT +
                                Math.abs(
                                    contact -
                                        ((route === 'skyway'
                                            ? (skywayProfileHeight(level, previous.x, ground(previous.x)) ??
                                              ground(previous.x))
                                            : ground(previous.x)) +
                                            FOOT)
                                );
                            assert.ok(
                                correction >= -1e-9 && correction <= travel + 1e-9,
                                `${id} x0 ${x0} v ${speed}: snap ${correction}`
                            );
                            worst = Math.max(worst, correction);
                            landed = true;
                            break;
                        }
                        assert.ok(p.y >= lower + FOOT - 1e-9, `${id} x0 ${x0}: inside the ground`);
                        previous = p;
                    }
                    assert.ok(landed, `${id} x0 ${x0}: lands`);
                    flights++;
                }
            }
        }
    }
    assert.ok(flights > 3000, `flights ${flights}`);
    assert.ok(worst <= 0.6, `worst snap ${worst}`);
});

void test('runtime on seeded terrain: a crest-rhythm rider crosses 4 km of Libre with bounded speed; tier and act reports follow', () => {
    for (const id of ['aube-des-dunes', 'arches-de-lune']) {
        const level = seededLevel(raw[id], 77);
        const state = makeRun(level);
        // Flow V3: this ride tests the terrain; the Libre storm (tests/journey-storm)
        // would end it before 4 km for a trick-less rider.
        assert.ok(state.storm);
        state.storm.enabled = false;
        let maxTier = 0,
            jumps = 0;
        for (let i = 0; i < 120 * 400 && state.x < 4000; i++) {
            const slope = terrainSlope(level, state.x);
            // Hold in the dips; release at crests and at every chasm lip.
            const gap = actLayout(level, Math.floor(state.x / ACT_LENGTH)).gaps.find(
                (g) => g.x0 - state.x > 0 && g.x0 - state.x < 1
            );
            if (state.grounded && !state.rail && state.wipeout === 0) {
                if (
                    gap ||
                    (state.pressed && slope > 0.05 && terrainSlope(level, state.x + state.speed * 0.1) < -0.02)
                ) {
                    state.pressed = false;
                    jump(state);
                    jumps++;
                } else if (slope < -0.05) state.pressed = true;
            } else if (!state.grounded) state.pressed = false;
            step(state, DT);
            assert.ok(Number.isFinite(state.x) && Number.isFinite(state.y));
            // Flow V3: the cap includes the Flow bonus (state.speedCapBonus) when the gauge fills.
            assert.ok(state.speed >= FLOW.floor - 1e-9 && state.speed <= W.speedCap(FLOW, state.speedCapBonus) + 1e-9);
            if (state.grounded && !state.rail) {
                assert.ok(state.y >= terrainHeight(level, state.x) + FOOT - 1e-6 || state.route === 'skyway');
            }
            maxTier = Math.max(maxTier, state.difficultyTier);
            assert.equal(state.difficultyTier, difficultyTier(level, state.x));
        }
        assert.ok(state.x >= 4000, `${id}: reached ${state.x.toFixed(0)}`);
        assert.ok(jumps > 20 && maxTier >= 3, `${id}: jumps ${jumps}, tier ${maxTier}`);
        assert.ok(state.chasmFalls <= 2, `${id}: falls ${state.chasmFalls}`);
        // act:end only for acts that offered a fork.
        const ends = state.events_.filter(([type]) => type === 'act:end').map(([, p]) => p.index as number);
        for (const index of ends) assert.ok(forkOfAct(level, index), `act ${index} reported without a fork`);
        const lastAct = Math.floor(state.x / ACT_LENGTH);
        for (let act = 0; act < lastAct; act++) assert.equal(ends.includes(act), !!forkOfAct(level, act), `act ${act}`);
    }
});

void test('hazard / phrase queries for later waves (storm, HUD) and a benchmark of the hot path', (t) => {
    const level = seededLevel(raw['les-falaises-roses'], 5);
    let seen = 0;
    for (let act = 2; act < 30; act++) {
        const layout = actLayout(level, act);
        for (const gap of layout.gaps) {
            assert.equal(hazardAt(level, (gap.x0 + gap.x1) / 2), gap);
            assert.equal(gapAt(level, gap.x0), null, 'the lip itself is ground');
            seen++;
        }
        for (const rock of layout.rocks) assert.equal(hazardAt(level, rock.x), rock);
        for (const phrase of layout.phrases)
            assert.equal(phraseAt(level, (phrase.x0 + phrase.x1) / 2)?.type, phrase.type);
    }
    assert.ok(seen > 0);
    assert.equal(hazardAt(raw['les-falaises-roses'], 500), null);
    assert.equal(phraseAt(level, 100), null, 'the authored intro has no phrases');
    // Benchmark: height queries on warm plans, and cold act builds.
    const warm = seededLevel(raw['aube-des-dunes'], 1);
    for (let x = 0; x < 10 * ACT_LENGTH; x += 1) terrainHeight(warm, x);
    let sink = 0;
    const calls = 2e6;
    let start = performance.now();
    for (let i = 0; i < calls; i++) sink += terrainHeight(warm, 480 + (i % 1900) * 1.13);
    const perCall = ((performance.now() - start) * 1e6) / calls;
    const cold = seededLevel(raw['les-falaises-roses'], 2);
    start = performance.now();
    for (let act = 1; act <= 60; act++) actLayout(cold, act);
    const perAct = (performance.now() - start) / 60;
    start = performance.now();
    for (let act = 1; act <= 60; act++) F.actFeatures(cold, act);
    const featuresPerAct = (performance.now() - start) / 60;
    t.diagnostic(
        `terrainHeight ${perCall.toFixed(0)} ns/call, act plan ${perAct.toFixed(2)} ms, features ${featuresPerAct.toFixed(2)} ms/act (sink ${sink.toFixed(0)})`
    );
    assert.ok(perCall < 1000, `terrainHeight ${perCall} ns`);
    assert.ok(perAct < 10 && featuresPerAct < 10, `plan ${perAct} ms, features ${featuresPerAct} ms`);
});
