import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { required } from '../../Scripts/shared/required.ts';
import type { JourneyLevel, JourneyState, RunMode } from '../../Scripts/journey/runtime/State.ts';
import type { Memory } from '../../Scripts/journey/Story.ts';
import type { Object3D } from 'three/webgpu';
import type { WeatherState } from '../../Scripts/journey/Weather.ts';

// R2b Voyage story (Story.js): deterministic memory placement on risky lines,
// reachability of the canonical lines, beat / chapter lookup, and the Voyage
// emits of the real runtime/Simulation.js step (presentation modules stubbed).
const stubs: Record<string, string> = {
    'World.ts': 'export function updateChunks() {} export function disposeObject() {}',
    'RiderPose.ts': 'export function updateRider() {}',
    'Feedback.ts':
        ['landingFeedback', 'pickupFeedback', 'grindFeedback', 'cadenceFeedback', 'grabFeedback', 'glideFeedback']
            .map((name) => `export function ${name}() {}`)
            .join('\n') +
        '\nexport function announce(state, message) { (globalThis.__notices ??= []).push(message); }' +
        // Onboarding hints wait for a free notice line: kept out of these notice lists.
        '\nexport function noticeFree() { return false; }',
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

const S = await import('../../Scripts/journey/Story.ts');
const { CHAPTERS } = await import('../../Scripts/journey/meta/Catalog.ts');
const { ACT_LENGTH, skywayHeight, launchVelocity, launchSpeed } =
    await import('../../Scripts/journey/WorldSequence.ts');
const { terrainHeight } = await import('../../Scripts/journey/Terrain.ts');
const { actFeatures, RIDER_FOOT } = await import('../../Scripts/journey/Features.ts');
const { createState } = await import('../../Scripts/journey/runtime/State.ts');
const { resetPlayer, step, windAcceleration, windSpeed, noticePoints, trickLabel, WIND_HEAD_MAX, WIND_TAIL_MAX } =
    await import('../../Scripts/journey/runtime/Simulation.ts');
const { nextTravelSpeed, FLOW, VOYAGE_FLOW } = await import('../../Scripts/journey/WorldSequence.ts');
const { createEventBus } = await import('../../Scripts/journey/meta/Events.ts');
const { createSequence } = await import('../../Scripts/journey/Sequence.ts');

const readLevel = async (id: string): Promise<JourneyLevel> =>
    JSON.parse(
        await readFile(
            new URL(`../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/${id}.json`, import.meta.url),
            'utf8'
        )
    );
const LEVEL_IDS = ['aube-des-dunes', 'les-falaises-roses', 'jardins-du-ciel', 'arches-de-lune'];
const levels = Object.fromEntries(
    await Promise.all(LEVEL_IDS.map(async (id): Promise<[string, JourneyLevel]> => [id, await readLevel(id)]))
);
const levelOf = (id: string) => {
    const level = levels[id];
    assert.ok(level, id);
    return level;
};
const worldOf = (level: JourneyLevel) => ({
    ground: (x: number) => terrainHeight(level, x),
    deck: (x: number) => skywayHeight(level, x, terrainHeight(level, x)),
    features: (act: number) => actFeatures(level, act),
});
const originals = CHAPTERS.filter((chapter) => levels[chapter.levelId]);

// Ballistic jump from `x0` on `surface` at speed v: does it pass through the memory window?
type Surface = (x: number) => number;
type MemoryPoint = Pick<Memory, 'x' | 'y' | 'route'>;
interface StoryPayload {
    chapterId: string;
    index: number;
    memoryId: string;
    beat: string;
    memories: boolean[];
    seconds: number;
}
const probe = globalThis as typeof globalThis & { __notices?: string[]; __sfx?: string[] };

function jumpReaches(
    memory: MemoryPoint,
    surface: Surface,
    x0: number,
    speed: number,
    charge: number,
    route: string | null
) {
    const slope = (surface(x0 + 0.25) - surface(x0 - 0.25)) * 2;
    const vy = launchVelocity(speed, slope, charge),
        v = launchSpeed(speed, charge);
    const y0 = surface(x0) + RIDER_FOOT;
    for (let x = memory.x - S.MEMORY_REACH_X; x <= memory.x + S.MEMORY_REACH_X; x += 0.05) {
        const t = (x - x0) / v;
        if (t > 0 && S.memoryReach(memory, x, y0 + vy * t - 10 * t * t, route)) return true;
    }
    return false;
}
const someTakeoff = (memory: MemoryPoint, surface: Surface, speed: number, charge: number, route: string | null) => {
    for (let x0 = memory.x - 30; x0 < memory.x - 1; x0 += 0.25)
        if (jumpReaches(memory, surface, x0, speed, charge, route)) return true;
    return false;
};

void test('placement is deterministic: 3 memories per chapter, off act 0, clear of seams', () => {
    for (const chapter of originals) {
        for (const start of [0, 5 * ACT_LENGTH]) {
            const world = worldOf(levelOf(chapter.levelId));
            const a = S.placeMemories(chapter, start, world),
                b = S.placeMemories(chapter, start, worldOf(levelOf(chapter.levelId)));
            assert.deepEqual(a, b);
            assert.equal(a.length, 3, chapter.id);
            assert.deepEqual(
                a.map((m) => m.index).sort((x, y) => x - y),
                [0, 1, 2]
            );
            assert.equal(new Set(a.map((m) => m.act)).size, 3, `${chapter.id} one memory per act`);
            for (const memory of a) {
                assert.equal(memory.id, `${chapter.id}:m${memory.index}`);
                assert.ok(memory.act > start / ACT_LENGTH && memory.act < start / ACT_LENGTH + chapter.acts, memory.id);
                const last = memory.act === start / ACT_LENGTH + chapter.acts - 1;
                assert.ok(
                    memory.local >= 12 && memory.local <= (last ? 188 : 228),
                    `${memory.id} local ${memory.local}`
                );
                assert.ok(Number.isFinite(memory.y));
            }
        }
    }
    // The chapter themes come through on the real levels (not only fallbacks).
    const kinds = new Set(
        originals.flatMap((chapter) =>
            S.placeMemories(chapter, 0, worldOf(levelOf(chapter.levelId))).map((m) => m.kind)
        )
    );
    for (const kind of ['skyway', 'crest', 'cadence', 'thermal'] as const) assert.ok(kinds.has(kind), kind);
});

void test('every memory is reachable on its risky line and missed by plain riding', () => {
    for (const chapter of originals) {
        for (const start of [0, 5 * ACT_LENGTH]) {
            const level = levelOf(chapter.levelId),
                world = worldOf(level);
            for (const memory of S.placeMemories(chapter, start, world)) {
                const ground = world.ground(memory.x);
                assert.equal(
                    S.memoryReach(memory, memory.x, ground + RIDER_FOOT, 'ground'),
                    false,
                    `${memory.id} ground ride`
                );
                if (memory.kind === 'skyway') {
                    const deck = (x: number) => world.deck(x) ?? world.ground(x);
                    assert.equal(
                        S.memoryReach(memory, memory.x, deck(memory.x) + RIDER_FOOT, 'skyway'),
                        false,
                        memory.id
                    );
                    assert.ok(someTakeoff(memory, deck, 11, 0, 'skyway'), `${memory.id} deck hop`);
                    // Route-aware: the same point from a ground jump does not count.
                    assert.equal(S.memoryReach(memory, memory.x, memory.y, 'ground'), false);
                } else if (memory.kind === 'crest') {
                    assert.ok(someTakeoff(memory, world.ground, 11, 1, null), `${memory.id} charged jump`);
                    assert.equal(someTakeoff(memory, world.ground, 11, 0, null), false, `${memory.id} tap jump misses`);
                } else if (memory.kind === 'cadence') {
                    const rail = actFeatures(level, memory.act).rails.find((r) => r.id === memory.railId);
                    assert.ok(rail, memory.id);
                    assert.ok(
                        S.memoryReach(memory, memory.x, S.cadenceArc(rail, memory.x), rail.route),
                        `${memory.id} hop`
                    );
                    assert.equal(
                        S.memoryReach(memory, memory.x, S.rollOffArc(rail, memory.x), rail.route),
                        false,
                        memory.id
                    );
                } else if (memory.kind === 'thermal') {
                    const thermal = actFeatures(level, memory.act).thermals.find((t) => t.id === memory.thermalId);
                    assert.ok(thermal, memory.id);
                    const line = S.wingLine(world, thermal, memory.x);
                    assert.ok(line !== null && S.memoryReach(memory, memory.x, line, null), `${memory.id} wing line`);
                    assert.equal(someTakeoff(memory, world.ground, 11, 0, null), false, `${memory.id} tap jump misses`);
                }
            }
        }
    }
});

void test('voyage chapters, beat positions and chapter lookup', () => {
    const segments = CHAPTERS.slice(1).map((chapter) => ({ levelId: chapter.levelId, acts: chapter.acts }));
    const entries = S.voyageChapters(segments, CHAPTERS, 'ch2');
    assert.deepEqual(
        entries.map((e) => e.chapter.id),
        ['ch2', 'ch3', 'ch4', 'ch5']
    );
    assert.deepEqual(
        entries.map((e) => e.start),
        [0, 6 * 240, 12 * 240, 20 * 240]
    );
    assert.equal(entries.at(-1)?.end, 24 * 240);
    // Level-id matching without a start chapter; index start; unknown segments dropped.
    assert.deepEqual(
        S.voyageChapters(segments, CHAPTERS).map((e) => e.chapter.id),
        ['ch2', 'ch3', 'ch4', 'ch5']
    );
    assert.deepEqual(
        S.voyageChapters(segments.slice(2), CHAPTERS, 3).map((e) => e.catalogIndex),
        [3, 4]
    );
    const beats = S.beatPositions(required(CHAPTERS[1], 'CHAPTERS[1]'), 1440);
    assert.deepEqual(
        beats.map((b) => b.x),
        [1440 + 20, 1440 + 3 * 240 + 60, 1440 + 5 * 240 + 200]
    );
    assert.deepEqual(
        beats.map((b) => b.beat),
        ['B0', 'B1', 'B2']
    );

    const flat = { ground: () => 0, deck: () => null, features: () => ({ rails: [], thermals: [] }) };
    const story = S.buildStory(entries, flat);
    assert.equal(story.chapters.length, 4);
    assert.equal(story.slots, 12);
    assert.equal(story.memories.length, 12); // fallbacks (crest) always place
    assert.ok(story.beats.every((beat, i) => i === 0 || beat.x >= (story.beats[i - 1]?.x ?? -Infinity)));
    assert.ok(Object.isFrozen(story.memories[0]));
});

void test('Simulation (voyage): beats, memory:found, chapter:end and arrival; Libre builds no story', () => {
    const level = levelOf('aube-des-dunes');
    const make = (mode: RunMode) => {
        const state = createState();
        state.level = level;
        state.mode = mode;
        state.events = createEventBus();
        // Two one-act chapters (dunes → canyon) keep the run short.
        state.sequence =
            mode === 'voyage'
                ? createSequence(
                      [
                          { levelId: 'aube-des-dunes', acts: 1, chapterIndex: 0, chapterId: 'ch1' },
                          { levelId: 'les-falaises-roses', acts: 1, chapterIndex: 1, chapterId: 'ch2' },
                      ],
                      levels
                  )
                : null;
        state.voyage = { chapterIndex: 0, startChapter: 'ch1' };
        resetPlayer(state);
        state.playing = true;
        return state;
    };
    const libre = make('libre');
    assert.equal(libre.story, null);
    assert.equal(libre.voyageArrived, false);

    const state = make('voyage');
    const events: [string, StoryPayload][] = [];
    assert.ok(state.events && state.story);
    state.events.on('*', (payload, type) => {
        if (type.startsWith('chapter:') || type === 'memory:found') events.push([type, payload as StoryPayload]);
    });
    assert.deepEqual(
        state.story.chapters.map((c) => [c.id, c.start, c.end]),
        [
            ['ch1', 0, 240],
            ['ch2', 240, 480],
        ]
    );
    const firstChapter = required(state.story.chapters[0], 'story.chapters[0]');
    const memory = required(firstChapter.memories[0], 'chapters[0].memories[0]');
    // Airborne on the memory's line, one step before it.
    Object.assign(state, {
        x: memory.x - state.speed / 120,
        y: memory.y + 0.05,
        vy: 0,
        grounded: false,
        airTime: 0.5,
        route: memory.route ?? 'ground',
    });
    probe.__sfx = [];
    step(state, 1 / 120);
    const found = events.find(([type]) => type === 'memory:found')?.[1];
    assert.ok(found, 'memory:found');
    assert.deepEqual([found.chapterId, found.index, found.memoryId], ['ch1', memory.index, memory.id]);
    assert.ok(probe.__sfx.includes('milestone'));
    assert.ok(events.some(([type, p]) => type === 'chapter:beat' && p.beat === 'B0')); // x passed 20
    step(state, 1 / 120);
    assert.equal(events.filter(([type]) => type === 'memory:found').length, 1, 'found once');

    // Cross the first chapter end (acts = 1 here): chapter:end, the run goes on.
    const ride = (x: number) =>
        Object.assign(state, {
            x,
            y: state.sequence!.terrainHeight(x) + RIDER_FOOT,
            vy: 0,
            grounded: true,
            route: 'ground',
        });
    ride(240 - 0.01);
    step(state, 1 / 120);
    const end = events.find(([type]) => type === 'chapter:end')?.[1];
    assert.ok(end, 'chapter:end');
    assert.equal(end.chapterId, 'ch1');
    assert.equal(end.memories.length, 3);
    assert.equal(required(end.memories[memory.index], 'end.memories[memory.index]'), true);
    assert.equal(end.memories.filter(Boolean).length, 1);
    assert.ok(end.seconds > 0);
    assert.equal(state.voyageArrived, false);
    ride(480 - 0.01);
    step(state, 1 / 120);
    const ends = events.filter(([type]) => type === 'chapter:end');
    assert.deepEqual(
        ends.map(([, p]) => p.chapterId),
        ['ch1', 'ch2']
    );
    const secondEnd = required(ends[1], 'chapter:end #2')[1];
    assert.deepEqual(secondEnd.memories, [false, false, false]);
    assert.equal(state.voyageArrived, true);
    step(state, 1 / 120);
    assert.equal(events.filter(([type]) => type === 'chapter:end').length, 2, 'chapter:end once each');
});

// R3 weather: the wind is a bounded ground-only term, so every jump/landing and
// reachability test above (ballistic arcs from launch speeds in [7.2, 28]) holds.
// Flow V1: the floor / cap are the run's travel profile (Libre 5–40, Voyage 7.2–40).
void test('weather wind: ground-only, bounded, floor/cap kept, never in the air, on rails or in Zen', () => {
    assert.equal(windAcceleration(null, 'libre', true), 0);
    assert.equal(windAcceleration({}, 'libre', true), 0);
    assert.equal(windAcceleration({ headwind: NaN }, 'libre', true), 0);
    assert.equal(windAcceleration({ headwind: 1 }, 'libre', false), 0, 'no wind in the air');
    assert.equal(windAcceleration({ headwind: 1 }, 'zen', true), 0, 'no wind in Zen');
    assert.equal(windAcceleration({ headwind: 1 }, 'voyage', true), -WIND_HEAD_MAX);
    assert.equal(windAcceleration({ headwind: -1 }, 'libre', true), WIND_TAIL_MAX);
    assert.ok(WIND_HEAD_MAX <= 0.22 && WIND_TAIL_MAX <= 0.14);
    for (let h = -3; h <= 3; h += 0.125) {
        const gusty = { headwind: h, gust: 1 };
        const a = windAcceleration(gusty, 'libre', true);
        assert.ok(a >= -WIND_HEAD_MAX && a <= WIND_TAIL_MAX, `headwind ${h}`);
        // The max headwind never exceeds the flat-ground friction (0.22 u/s²) and never breaks the floor/cap.
        for (const profile of [FLOW, VOYAGE_FLOW]) {
            for (const v of [profile.floor, profile.floor + 0.001, 12, profile.cap - 0.001, profile.cap]) {
                const next = windSpeed(
                    nextTravelSpeed(v, 0, true, 1 / 120, true, profile),
                    a,
                    1 / 120,
                    profile.floor,
                    profile.cap
                );
                assert.ok(next >= profile.floor && next <= profile.cap, `${v} → ${next}`);
            }
        }
    }
    assert.equal(windSpeed(FLOW.floor, -WIND_HEAD_MAX, 1), FLOW.floor);
    assert.equal(windSpeed(FLOW.cap, WIND_TAIL_MAX, 1), FLOW.cap);
    assert.equal(windSpeed(7.2, -WIND_HEAD_MAX, 1, VOYAGE_FLOW.floor, VOYAGE_FLOW.cap), 7.2);

    const level = levelOf('aube-des-dunes');
    const run = (mode: RunMode, weather: WeatherState | null, setup: (state: JourneyState) => void) => {
        const state = createState();
        state.level = level;
        state.mode = mode;
        resetPlayer(state);
        state.playing = true;
        state.weather = weather;
        setup(state);
        for (let i = 0; i < 60; i++) step(state, 1 / 120);
        return state;
    };
    const air = (s: JourneyState) =>
        Object.assign(s, { x: 60, y: terrainHeight(level, 60) + 6, vy: 4, grounded: false, airTime: 0.1, speed: 14 });
    const sand = (s: JourneyState) =>
        Object.assign(s, { x: 60, y: terrainHeight(level, 60) + RIDER_FOOT, vy: 0, grounded: true, speed: 14 });
    const storm = {
        kind: 'sandstorm',
        headwind: 1,
        gust: 1,
        intensity: 1,
        visibility: 0.45,
    } as Partial<WeatherState> as WeatherState;
    const calmAir = run('libre', null, air),
        windAir = run('libre', storm, air);
    assert.deepEqual(
        [windAir.x, windAir.y, windAir.vy, windAir.speed],
        [calmAir.x, calmAir.y, calmAir.vy, calmAir.speed],
        'airborne flight is untouched by the wind'
    );
    const calm = run('libre', null, sand),
        windy = run('libre', storm, sand),
        zen = run('zen', storm, sand);
    const calmZen = run('zen', null, sand);
    assert.deepEqual([zen.x, zen.speed], [calmZen.x, calmZen.speed], 'Zen ignores the wind');
    const loss = calm.speed - windy.speed;
    assert.ok(loss > 0 && loss <= WIND_HEAD_MAX * 0.5 + 1e-9, `headwind loss ${loss} over 0.5 s`);
    const tail = run('libre', { ...storm, headwind: -1 }, sand);
    assert.ok(tail.speed > calm.speed && tail.speed - calm.speed <= WIND_TAIL_MAX * 0.5 + 1e-9);
    // A long headwind ride from the floor never drops under it (Libre 5, Voyage 7.2).
    for (const [mode, floor] of [
        ['libre', FLOW.floor],
        ['voyage', VOYAGE_FLOW.floor],
    ] as const) {
        const slow = run(mode, storm, (s) => {
            sand(s);
            s.speed = floor;
        });
        for (let i = 0; i < 600; i++) {
            step(slow, 1 / 120);
            assert.ok(slow.speed >= floor, `${mode}: ${slow.speed}`);
        }
    }
});

// ISS-030: Voyage and Zen notices never show numbers; Libre is unchanged.
void test('notices: Libre keeps points, Voyage and Zen use words only', () => {
    assert.equal(noticePoints('libre', 100, 2), ' · +100 ×2');
    assert.equal(noticePoints('libre', 100), ' · +100');
    assert.equal(noticePoints('voyage', 100, 2), '');
    assert.equal(noticePoints('zen', 100), '');
    // Flow V3 named tricks (Combo.trickName): saltos, « arrière », « saisi », « tendue ».
    assert.equal(trickLabel(2, 2, 'libre'), 'DOUBLE SALTO SAISI · SAISIE ×2');
    assert.equal(trickLabel(1, 1, 'libre'), 'SALTO SAISI');
    assert.equal(trickLabel(3, 0, 'libre', true), 'TRIPLE SALTO ARRIÈRE');
    assert.equal(trickLabel(0, 1, 'libre', false, 1), 'SAISIE TENDUE');
    assert.equal(trickLabel(2, 2, 'voyage'), 'DOUBLE SALTO SAISI · SAISIES MULTIPLES');
    assert.equal(trickLabel(5, 0, 'zen'), 'SALTOS EN CASCADE');
    assert.equal(trickLabel(6, 0, 'libre'), 'SALTO ×6');
    for (let turns = 0; turns < 7; turns++) {
        for (let grabs = 0; grabs < 5; grabs++) {
            for (const mode of ['voyage', 'zen'] as const) {
                for (const back of [false, true])
                    assert.doesNotMatch(trickLabel(turns, grabs, mode, back, grabs), /\d/);
            }
        }
    }
    const level = levelOf('aube-des-dunes');
    const notices = (mode: RunMode) => {
        const state = createState();
        state.level = level;
        state.mode = mode;
        resetPlayer(state);
        state.playing = true;
        const x = 499.95,
            y = terrainHeight(level, x) + RIDER_FOOT;
        Object.assign(state, { x, y, vy: 0, grounded: true, route: 'ground', speed: 10 });
        state.collectibles = [
            { id: 'level:t', x: x + 0.05, y, route: null, points: 100, mesh: { visible: true } as Object3D },
        ];
        probe.__notices = [];
        step(state, 1 / 120); // relic + 500 m milestone on the same step
        return probe.__notices;
    };
    // (500 m is also an act seam: « NOUVEL HORIZON · … » follows.)
    assert.deepEqual(notices('libre').slice(0, 2), ['ÉCLAT TROUVÉ · +100', '500 MÈTRES · +300']);
    for (const mode of ['voyage', 'zen'] as const) {
        const shown = notices(mode);
        assert.equal(shown.length, 3, mode);
        assert.equal(shown[0], 'ÉCLAT TROUVÉ');
        for (const message of shown) assert.doesNotMatch(message, /\d/, `${mode}: ${message}`);
    }
});

// R4 balance: a crest follows the tap arcs of its run-up (not the highest ground
// of the last 30 u), so a full charge takes it from 8.5 m/s and taps miss to 20 m/s.
void test('crest memories: full charge reaches them at 8.5–20 m/s, tap jumps miss up to 20 m/s', () => {
    let crests = 0;
    for (const chapter of originals) {
        for (const start of [0, 5 * ACT_LENGTH]) {
            const world = worldOf(levelOf(chapter.levelId));
            for (const memory of S.placeMemories(chapter, start, world)) {
                if (memory.kind !== 'crest') continue;
                crests++;
                for (const speed of [8.5, 11, 14, 17, 20]) {
                    assert.ok(S.chargedReach(world.ground, memory, speed), `${memory.id}@${start} charged ${speed}`);
                    // Tap arcs stop at the ground (a steep terrace launches a fast tap high).
                    assert.equal(
                        S.chargedReach(world.ground, memory, speed, 0),
                        false,
                        `${memory.id}@${start} tap ${speed}`
                    );
                    if (speed <= 14) assert.equal(someTakeoff(memory, world.ground, speed, 0, null), false);
                }
                assert.ok(memory.y - world.ground(memory.x) >= RIDER_FOOT + S.MEMORY_REACH_Y + S.CREST_TAP_MARGIN);
            }
        }
    }
    assert.ok(crests >= 3, `crests placed: ${crests}`);
    // Flat ground: the arc rule matches the old 4.4 lift within a few centimetres.
    const flat = S.tapCeiling(() => 0, 500) + S.MEMORY_REACH_Y + S.CREST_TAP_MARGIN - RIDER_FOOT;
    assert.ok(Math.abs(flat - S.CREST_MEMORY_LIFT) < 0.1, `flat lift ${flat}`);
});
