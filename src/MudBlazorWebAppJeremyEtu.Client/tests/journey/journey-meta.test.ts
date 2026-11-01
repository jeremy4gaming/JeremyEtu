// H2-008 — pure meta foundation: Events, Catalog, Progression, Save.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import type { EventContractEntry } from '../../Scripts/journey/meta/Events.ts';
import {
    ANY,
    EVENT,
    EVENT_CONTRACT,
    STEP_ORDER,
    MAX_EMIT_DEPTH,
    createEventBus,
    createEventRecorder,
    validateEvent,
} from '../../Scripts/journey/meta/Events.ts';
import * as Catalog from '../../Scripts/journey/meta/Catalog.ts';
import * as P from '../../Scripts/journey/meta/Progression.ts';
import type {
    Effect,
    Goal,
    Model,
    Payload,
    RunReport,
    RunSummary,
    Where,
} from '../../Scripts/journey/meta/Progression.ts';
import type { Level } from '../../Scripts/journey/Terrain.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { MetaBridgeOptions, MetaTarget, TimerHandle } from '../../Scripts/journey/runtime/MetaBridge.ts';
import type { LoadResult, Save, UnknownRecord } from '../../Scripts/journey/meta/Save.ts';
import {
    BACKUP_KEY,
    LEGACY_BEST_PREFIX,
    SAVE_KEY,
    SAVE_VERSION,
    createDefaultSave,
    createMemoryStorage,
    loadSave,
    migrateSave,
    readLegacyBests,
    sanitizeSave,
    writeSave,
} from '../../Scripts/journey/meta/Save.ts';

const { LEVEL_IDS, MISSIONS, ACHIEVEMENTS, COSMETICS, CHAPTERS, BIOMES } = Catalog;
const DUNES = LEVEL_IDS.dunes,
    CANYON = LEVEL_IDS.canyon,
    OASIS = LEVEL_IDS.oasis,
    RUINS = LEVEL_IDS.ruins;
const ALL_ON = { grind: true, grab: true, glide: true, obstacles: true, reverse: true, voyage: true };
// R4: shipped mechanics + Voyage are ON by default; ALL_OFF reproduces a build without them.
const ALL_OFF = { grind: false, grab: false, glide: false, obstacles: false, reverse: false, voyage: false };
const CONTRACT: Record<string, EventContractEntry> = EVENT_CONTRACT;
const asGoal = (goal: unknown) => goal as Goal;
const now = () => 1_727_294_400_000;

function missionOf(id: string) {
    const found = Catalog.missionById(id);
    assert.ok(found, id);
    return found;
}
function load(...args: Parameters<typeof loadSave>): LoadResult & { save: Save } {
    const result = loadSave(...args);
    assert.ok(result.save);
    return result as LoadResult & { save: Save };
}
function model(options: Parameters<typeof P.createModel>[1] = {}, save: unknown = null): Model {
    return P.createModel(save, { now, random: () => 0.25, ...options });
}
function start(m: Model, mode = 'libre', levelId: string | null = DUNES, chapterId: string | number | null = null) {
    return P.applyEvent(m, 'run:start', { mode, levelId, chapterId, t: 0, x: 2 } as Payload);
}
function endOrNull(m: Model, summary: RunSummary = {}) {
    const effects = P.applyEvent(m, 'run:end', {
        reason: 'quit',
        distance: 0,
        score: 0,
        coins: 0,
        seconds: 0,
        mastery: 0,
        bestBank: { multiplier: 0, points: 0 },
        t: 0,
        x: 0,
        ...summary,
    });
    return (effects[0]?.report ?? null) as RunReport | null;
}
function end(m: Model, summary: RunSummary = {}): RunReport {
    const report = endOrNull(m, summary);
    assert.ok(report);
    return report;
}
type GameEvent = [string, Payload];
const trick = (t: number, x: number, extra: Payload = {}): GameEvent => [
    'trick',
    { kind: 'flip', turns: 1, route: 'ground', inPassage: false, points: 250, multiplier: 1, t, x, ...extra },
];
const bank = (t: number, x: number, multiplier: number): GameEvent => [
    'combo:bank',
    { points: 500, multiplier, links: multiplier * 3, tricks: 2, final: false, t, x },
];
function feed(m: Model, events: GameEvent[]) {
    const out: Effect[] = [];
    for (const [type, payload] of events) out.push(...P.applyEvent(m, type, payload));
    return out;
}
function withLevel(level: number, extra: Partial<Save> = {}) {
    const save = createDefaultSave({ now, seed: 1234 });
    save.profile.xp = Catalog.xpToReachLevel(level);
    return Object.assign(save, extra);
}
function forceMissions(m: Model, ids: string[]) {
    m.save.missions.active = ids.map((id) => ({ id, best: 0, idleRuns: 0, done: false, echo: false }));
}

// ---------------------------------------------------------------- Events
void describe('Events bus', () => {
    void test('fixed ordering: subscription order, then wildcard listeners', () => {
        const bus = createEventBus();
        const log: string[] = [];
        bus.on(ANY, (p, type) => log.push(`*1:${type}`));
        bus.on('trick', () => log.push('a'));
        bus.on('trick', () => log.push('b'));
        bus.on(ANY, () => log.push('*2'));
        assert.equal(bus.emit('trick', { t: 0, x: 0 }), 4);
        assert.deepEqual(log, ['a', 'b', '*1:trick', '*2']);
        assert.equal(bus.emit(ANY, {}), 0, "'*' is not emittable");
    });

    void test('unsubscribe during emit is safe; removed listeners are not called afterwards', () => {
        const bus = createEventBus();
        const log: string[] = [];
        let offB: () => boolean = () => false;
        const offA = bus.on('landing', () => {
            log.push('a');
            offA();
            offB();
        });
        offB = bus.on('landing', () => log.push('b'));
        bus.on('landing', () => log.push('c'));
        bus.emit('landing', {});
        bus.emit('landing', {});
        assert.deepEqual(log, ['a', 'c', 'c']);
        assert.equal(bus.listenerCount('landing'), 1);
        assert.equal(offA(), false, 'double unsubscribe is a no-op');
    });

    void test('subscribe during emit starts on the next emit; nested emits run depth-first', () => {
        const bus = createEventBus();
        const log: string[] = [];
        bus.on('a', () => {
            log.push('a1');
            bus.on('a', () => log.push('late'));
            bus.emit('b', {});
            log.push('a1-after');
        });
        bus.on('b', () => log.push('b'));
        bus.on('a', () => log.push('a2'));
        bus.emit('a', {});
        assert.deepEqual(log, ['a1', 'b', 'a1-after', 'a2']);
        log.length = 0;
        bus.emit('a', {});
        assert.deepEqual(log.slice(-1), ['late']);
    });

    void test('a throwing listener never breaks the emitter; runaway re-entry is capped', () => {
        const errors: string[] = [];
        const bus = createEventBus({ onError: (error, type) => errors.push(type) });
        const log: string[] = [];
        bus.on('x', () => {
            throw new Error('boom');
        });
        bus.on('x', () => log.push('ok'));
        bus.emit('x', {});
        assert.deepEqual(log, ['ok']);
        assert.deepEqual(errors, ['x']);
        let calls = 0;
        bus.on('loop', () => {
            calls++;
            bus.emit('loop', {});
        });
        bus.emit('loop', {});
        assert.equal(calls, MAX_EMIT_DEPTH);
        assert.ok(errors.length >= 2);
    });

    void test('once, clear, listenerCount and payload identity', () => {
        const bus = createEventBus();
        const payload = { t: 1, x: 2 };
        let seen: unknown = null,
            count = 0;
        bus.once('pickup', (p) => {
            seen = p;
            count++;
        });
        bus.emit('pickup', payload);
        bus.emit('pickup', payload);
        assert.equal(count, 1);
        assert.equal(seen, payload, 'payload is passed through, not copied');
        bus.on('a', () => {});
        bus.on('b', () => {});
        assert.equal(bus.listenerCount(), 2);
        bus.clear();
        assert.equal(bus.listenerCount(), 0);
        assert.equal(bus.emit('a', {}), 0);
    });

    void test('recorder keeps the last N events in order', () => {
        const bus = createEventBus();
        const recorder = createEventRecorder(bus, 3);
        for (let i = 0; i < 5; i++) bus.emit('distance', { meters: i * 100, t: i, x: i * 100 });
        assert.deepEqual(
            recorder.entries().map((e) => (e.payload as Payload).meters),
            [200, 300, 400]
        );
        assert.equal(recorder.total(), 5);
        recorder.dispose();
        assert.equal(bus.listenerCount(ANY), 0);
    });

    void test('contract: every event name has fields; step order uses known events; validator', () => {
        for (const name of Object.values(EVENT)) assert.ok(CONTRACT[name], name);
        for (const name of STEP_ORDER) assert.ok(CONTRACT[name], name);
        assert.equal(
            validateEvent('trick', {
                kind: 'flip',
                turns: 1,
                route: 'ground',
                inPassage: false,
                points: 250,
                multiplier: 1,
                t: 0,
                x: 3,
            }),
            null
        );
        assert.match(validateEvent('trick', { kind: 'flip', t: 0, x: 1 }) as string, /missing/);
        assert.match(validateEvent('trick', { kind: 'flip' }) as string, /t must/);
        assert.match(validateEvent('nope', {}) as string, /unknown/);
        // Every event a catalog goal listens to exists in the contract.
        const goals = [
            ...MISSIONS.map((m) => asGoal(m.goal)),
            ...ACHIEVEMENTS.filter((a) => a.goal).map((a) => asGoal(a.goal)),
        ];
        for (const goal of goals)
            for (const type of P.goalTypes(goal)) if (type !== '*') assert.ok(CONTRACT[type], type);
    });

    void test('mechanic events are flagged in the contract', () => {
        for (const type of ['grind:start', 'grind:end', 'glide:start', 'glide:end', 'obstacle:clear', 'obstacle:hit']) {
            assert.ok(CONTRACT[type].flag, type);
        }
    });
});

// ---------------------------------------------------------------- Catalog
void describe('Catalog', () => {
    // Flow V4: + M31–M41 (back flip, storm time, Flow, chasms, triple / quadruple, « au ras », challenges).
    void test('41 missions in 4 tiers with unique ids and valid goals', () => {
        assert.equal(MISSIONS.length, 41);
        assert.equal(new Set(MISSIONS.map((m) => m.id)).size, 41);
        const tiers = [1, 2, 3, 4].map((t) => MISSIONS.filter((m) => m.tier === t).length);
        assert.deepEqual(tiers, [9, 15, 12, 5]);
        const flags = Object.keys(Catalog.DEFAULT_FEATURES);
        for (const mission of MISSIONS) {
            assert.ok(['run', 'cumul'].includes(mission.scope), mission.id);
            assert.ok(!mission.mode || ['libre', 'voyage'].includes(mission.mode), mission.id);
            assert.ok(
                ['count', 'max', 'distinct', 'cleanDistance', 'streak', 'sequence', 'perBiome', 'time'].includes(
                    mission.goal.eval
                ),
                mission.id
            );
            assert.ok(mission.goal.target > 0 && mission.text && mission.hint, mission.id);
            if (mission.biome) assert.ok(Catalog.biomeById(mission.biome), mission.id);
            for (const flag of mission.requires ?? []) assert.ok(flags.includes(flag), `${mission.id} ${flag}`);
            if (mission.reward) {
                const item = Catalog.cosmeticById(mission.reward);
                assert.equal(item?.source.id, mission.id, `${mission.id} reward source`);
            }
        }
        assert.ok(Object.isFrozen(MISSIONS[0].goal));
    });

    void test('cosmetics (~30), 29 achievements, 5 chapters, 15 memories, unlock rules', () => {
        assert.ok(COSMETICS.length >= 30);
        assert.equal(new Set(COSMETICS.map((c) => c.id)).size, COSMETICS.length);
        for (const slot of Catalog.COSMETIC_SLOTS) {
            assert.equal(
                Catalog.cosmeticById(Catalog.DEFAULT_EQUIPPED[slot as keyof typeof Catalog.DEFAULT_EQUIPPED])?.source
                    .type,
                'default'
            );
        }
        for (const item of COSMETICS.filter((c) => c.source.type === 'mission')) {
            assert.equal(Catalog.missionById(item.source.id as string)?.reward, item.id, item.id);
        }
        assert.equal(ACHIEVEMENTS.length, 29);
        assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, 29);
        for (const a of ACHIEVEMENTS) assert.ok(a.goal || a.meta, a.id);
        assert.equal(CHAPTERS.length, 5);
        assert.equal(Catalog.MEMORY_TOTAL, 15);
        assert.equal(
            CHAPTERS.reduce((sum, c) => sum + c.acts, 0),
            29
        );
        assert.deepEqual(Catalog.ORIGINAL_LEVEL_IDS, [DUNES, CANYON, OASIS, RUINS]);
        assert.ok(BIOMES.find((b) => b.levelId === LEVEL_IDS.finale)?.ending);
    });

    // Flow V2: obstacles ship with the seeded terrain. Flow V4: the V3 back flip is mapped, `reverse` is on.
    void test('shipped mechanics (obstacles since Flow V2, the back flip since Flow V4) and Voyage are ON by default', () => {
        const features = Catalog.resolveFeatures(undefined);
        for (const flag of ['grind', 'grab', 'glide', 'voyage', 'obstacles', 'reverse'])
            assert.equal(features[flag as keyof typeof features], true, flag);
        assert.deepEqual(Catalog.enabledTrickKinds(features), ['flip', 'grab', 'grind', 'cadence', 'reverse']);
        assert.deepEqual(Catalog.enabledTrickKinds(Catalog.resolveFeatures(ALL_OFF)), ['flip']);
        assert.deepEqual(Catalog.enabledTrickKinds(Catalog.resolveFeatures(ALL_ON)), [
            'flip',
            'grab',
            'grind',
            'cadence',
            'reverse',
        ]);
        const gated = MISSIONS.filter((m) => !Catalog.featuresAllow(m.requires, features)).map((m) => m.id);
        assert.deepEqual(gated, [], 'the obstacle missions M18 / M26 are revealed');
        const gatedOff = MISSIONS.filter(
            (m) => !Catalog.featuresAllow(m.requires, Catalog.resolveFeatures(ALL_OFF))
        ).map((m) => m.id);
        assert.deepEqual(gatedOff, ['M15', 'M16', 'M17', 'M18', 'M19', 'M25', 'M26', 'M29', 'M31', 'M36', 'M37']);
        assert.deepEqual(
            ACHIEVEMENTS.filter((a) => !Catalog.featuresAllow(a.requires, features)).map((a) => a.id),
            []
        );
        assert.deepEqual(
            COSMETICS.filter((c) => !Catalog.featuresAllow(c.requires, features)).map((c) => c.id),
            []
        );
    });
});

// ---------------------------------------------------------------- XP curve
void describe('XP curve and levels', () => {
    void test('cost 200 + 50·(L−1) and cumulative table', () => {
        assert.equal(P.xpForLevel(1), 200);
        assert.equal(P.xpForLevel(2), 250);
        assert.equal(P.xpForLevel(19), 1100);
        assert.equal(P.xpForLevel(20), 0, 'no cost beyond the cap');
        const table = [
            200, 450, 750, 1100, 1500, 1950, 2450, 3000, 3600, 4250, 4950, 5700, 6500, 7350, 8250, 9200, 10200, 11250,
            12350,
        ];
        table.forEach((xp, i) => assert.equal(P.xpToReachLevel(i + 2), xp, `level ${i + 2}`));
        for (let l = 1; l < 20; l++) assert.equal(P.xpToReachLevel(l + 1) - P.xpToReachLevel(l), P.xpForLevel(l));
    });

    void test('level boundaries, cap 20 and stars', () => {
        assert.equal(P.levelForXp(0), 1);
        assert.equal(P.levelForXp(199), 1);
        assert.equal(P.levelForXp(200), 2);
        assert.equal(P.levelForXp(449), 2);
        assert.equal(P.levelForXp(12349), 19);
        assert.equal(P.levelForXp(12350), 20);
        assert.equal(P.levelForXp(1e9), 20);
        assert.equal(P.levelForXp(-5), 1);
        assert.equal(P.levelForXp(NaN), 1);
        assert.equal(P.starsForXp(12350 + 999), 0);
        assert.equal(P.starsForXp(12350 + 2500), 2);
        const progress = P.levelProgress(300);
        assert.deepEqual([progress.level, progress.into, progress.needed], [2, 100, 250]);
        assert.equal(P.levelProgress(20000).capped, true);
    });

    void test('tier gating by level: I from 1, II from 3, III from 7, IV from 12', () => {
        assert.deepEqual([1, 2, 3, 6, 7, 11, 12, 20].map(P.tierForLevel), [1, 1, 2, 2, 3, 3, 4, 4]);
    });
});

// ---------------------------------------------------------------- Progression
void describe('Progression — XP sources', () => {
    // Flow V4: a medal (score threshold, first time per tier and level) is skill XP of
    // its own bucket, tested in journey-progression; raw score itself still gives nothing.
    void test('distance XP 1/25 m, capped at 80 per run; no XP from raw score', () => {
        const m = model();
        start(m);
        const report = end(m, { distance: 10_000, score: 999, seconds: 600 });
        assert.equal(report.xp.distance, 80);
        assert.equal(report.xp.total, 80);
        start(m);
        assert.equal(end(m, { distance: 1010 }).xp.distance, 40);
    });

    void test('best banked combo gives XP once, highest only; mastery XP only in Libre', () => {
        const m = model();
        start(m);
        feed(m, [bank(1, 50, 2), bank(2, 90, 4), bank(3, 120, 3)]);
        const report = end(m, { mastery: 3 });
        assert.equal(report.xp.combo, 35);
        assert.equal(report.xp.mastery, 40);
        start(m, 'voyage', DUNES, 'ch1');
        feed(m, [['mastery:complete', { flag: 1, bonus: 250, t: 1, x: 10 }]]);
        assert.equal(end(m, { mastery: 7 }).xp.mastery, 0);
    });

    void test('Zen awards nothing: no XP, missions, achievements, bests or run stats', () => {
        const m = model();
        const before = structuredClone(m.save);
        start(m, 'zen');
        const effects = feed(m, [
            trick(1, 20, { turns: 3 }),
            bank(2, 60, 5),
            ['distance', { meters: 3000, t: 200, x: 3000 }],
        ]);
        assert.deepEqual(effects, []);
        const report = end(m, { distance: 3000, seconds: 700, mastery: 7, bestBank: { multiplier: 5, points: 9000 } });
        assert.equal(report.xp.total, 0);
        assert.equal(m.save.profile.xp, before.profile.xp);
        assert.deepEqual(m.save.missions.active, before.missions.active);
        assert.equal(m.save.libre.best[DUNES], undefined);
        assert.equal(m.save.stats.runs, 0);
        assert.equal(m.save.stats.zenSeconds, 700);
        // Only the hidden recognition (0 XP) is recorded, revealed later in the Carnet.
        assert.deepEqual(Object.keys(m.save.achievements), ['A16']);
        assert.deepEqual(report.achievements, []);
    });

    void test('events outside a run are ignored; a second run:end is a no-op', () => {
        const m = model();
        assert.equal(P.applyEvent(m, 'trick', trick(0, 0)[1]), P.EMPTY);
        start(m);
        assert.ok(end(m));
        assert.equal(endOrNull(m), null);
    });

    void test('run:start during a run finishes the previous one (no lost distance XP)', () => {
        const m = model();
        start(m);
        feed(m, [['distance', { meters: 500, t: 40, x: 500 }]]);
        start(m);
        assert.equal(m.save.profile.xp, 20);
        assert.equal(m.save.stats.runs, 1);
    });
});

void describe('Progression — achievements', () => {
    void test('idempotent: unlocked once, XP once, even with duplicate events and new runs', () => {
        const m = model();
        start(m);
        const first = feed(m, [trick(1, 20), trick(2, 40)]).filter((e) => e.kind === 'achievement');
        assert.deepEqual(
            first.map((e) => e.id),
            ['A01']
        );
        end(m);
        start(m);
        assert.equal(feed(m, [trick(1, 20)]).filter((e) => e.kind === 'achievement').length, 0);
        end(m);
        assert.equal(m.save.achievements.A01, now());
        assert.equal(Object.keys(m.save.achievements).length, 1);
    });

    void test('clean distance with faults (A06) and sequence window (A11)', () => {
        const m = model();
        start(m);
        feed(m, [
            ['distance', { meters: 1000, t: 60, x: 1000 }],
            [
                'landing',
                {
                    kind: 'difficult',
                    route: 'ground',
                    turns: 0,
                    tricks: 0,
                    airTime: 1,
                    enteredSkyway: false,
                    t: 61,
                    x: 1010,
                },
            ],
            ['distance', { meters: 2400, t: 150, x: 2400 }],
        ]);
        assert.equal(m.save.achievements.A06, undefined, 'fault reset the clean stretch');
        const unlocked = feed(m, [['distance', { meters: 2600, t: 160, x: 2600 }]]).map((e) => e.id);
        assert.ok(unlocked.includes('A06'));
        feed(m, [['wipeout', { lost: { points: 0, multiplier: 1, links: 0 }, t: 170, x: 2700 }], trick(176, 2780)]);
        assert.equal(m.save.achievements.A11, undefined, 'too late (> 5 s)');
        feed(m, [['wipeout', { lost: { points: 0, multiplier: 1, links: 0 }, t: 180, x: 2800 }], trick(184, 2850)]);
        assert.ok(m.save.achievements.A11);
    });

    void test('act streaks (A07) reset on a missed act', () => {
        const m = model();
        start(m);
        const act = (i: number, skyway: boolean): GameEvent => [
            'act:end',
            {
                index: i,
                skyway,
                skywayTricks: 0,
                highTaken: 0,
                highTotal: 5,
                lowTaken: 0,
                lowTotal: 3,
                lowComplete: false,
                t: i * 20,
                x: (i + 1) * 240,
            },
        ];
        feed(m, [act(0, true), act(1, true), act(2, true), act(3, true), act(4, false), act(5, true)]);
        assert.equal(m.save.achievements.A07, undefined);
        feed(m, [act(6, true), act(7, true), act(8, true), act(9, true)]);
        assert.ok(m.save.achievements.A07);
    });

    void test('retroactive A09 from legacy bests, A10 mastery in every biome, A20 level 20 grants T6', () => {
        const storage = createMemoryStorage(
            Object.fromEntries(Catalog.ORIGINAL_LEVEL_IDS.map((id) => [LEGACY_BEST_PREFIX + id, '2100']))
        );
        const m = model({}, load(storage, { now }).save);
        assert.ok(m.save.achievements.A09);
        assert.deepEqual(m.save.unlocks.biomes, Catalog.ORIGINAL_LEVEL_IDS);
        for (const id of Catalog.ORIGINAL_LEVEL_IDS) {
            start(m, 'libre', id);
            end(m, { mastery: 7 });
        }
        assert.ok(m.save.achievements.A10);
        m.save.profile.xp = 12_340;
        start(m);
        end(m, { distance: 400 });
        assert.equal(m.save.profile.level, 20);
        assert.ok(m.save.achievements.A20);
        assert.ok(m.save.cosmetics.owned.includes('T6'));
    });

    void test('feature-gated achievements stay dormant until their flag is on', () => {
        const off = model({ features: ALL_OFF });
        start(off);
        feed(off, [
            ['grind:end', { railId: 'r1', surface: 'lintel', length: 50, cadence: true, exit: 'hop', t: 3, x: 90 }],
        ]);
        assert.equal(off.save.achievements.A17, undefined);
        assert.ok(!P.achievementList(off).some((a) => a.id === 'A17'));
        const on = model({ features: { grind: true } });
        start(on);
        feed(on, [
            ['grind:end', { railId: 'r1', surface: 'lintel', length: 50, cadence: true, exit: 'hop', t: 3, x: 90 }],
        ]);
        assert.ok(on.save.achievements.A17);
    });

    void test('hidden achievements are masked until unlocked', () => {
        const m = model();
        const silence = P.achievementList(m).find((a) => a.id === 'A16');
        assert.equal(silence?.name, '???');
    });
});

void describe('Progression — missions', () => {
    void test('new players get 3 tier-I missions; draw is deterministic per seed', () => {
        const a = model({}, createDefaultSave({ now, seed: 42 }));
        const b = model({}, createDefaultSave({ now, seed: 42 }));
        const ids = a.save.missions.active.map((e) => e.id);
        assert.equal(ids.length, 3);
        assert.deepEqual(
            b.save.missions.active.map((e) => e.id),
            ids
        );
        for (const id of ids) assert.equal(missionOf(id).tier, 1);
    });

    void test('tier gating and "at least one of the highest unlocked tier"', () => {
        for (const [level, tier] of [
            [3, 2],
            [7, 3],
            [12, 4],
        ]) {
            const m = model({}, withLevel(level));
            const tiers = m.save.missions.active.map((e) => missionOf(e.id).tier);
            assert.ok(Math.max(...tiers) === tier, `level ${level}: ${tiers.join(',')}`);
            assert.ok(tiers.every((t) => t <= tier));
        }
    });

    void test('diversity: at most one biome-specific, one mechanic and one cumulative mission', () => {
        for (let seed = 1; seed < 60; seed++) {
            const save = withLevel(12, {});
            save.seed = seed;
            save.unlocks.biomes = [...Catalog.ORIGINAL_LEVEL_IDS];
            const m = model({ features: ALL_ON }, save);
            const defs = m.save.missions.active.map((e) => missionOf(e.id));
            assert.equal(defs.length, 3);
            assert.ok(defs.filter((d) => d.biome).length <= 1, `seed ${seed}`);
            assert.ok(defs.filter(Catalog.isMechanicMission).length <= 1, `seed ${seed}`);
            assert.ok(defs.filter((d) => d.scope === 'cumul').length <= 1, `seed ${seed}`);
        }
    });

    void test('feature-flagged missions are never drawn while their mechanic is off', () => {
        const gated = new Set(MISSIONS.filter((m) => m.requires?.length).map((m) => m.id));
        for (let seed = 1; seed < 80; seed++) {
            const save = withLevel(12);
            save.seed = seed;
            save.unlocks.biomes = [...Catalog.ORIGINAL_LEVEL_IDS];
            const m = model({ features: ALL_OFF }, save);
            for (let swap = 0; swap < 5; swap++) P.swapMission(m, swap % 3);
            for (const entry of m.save.missions.active) assert.ok(!gated.has(entry.id), `${seed} ${entry.id}`);
        }
        // Turning a flag off later removes an active gated mission from the slots.
        const m = model({ features: ALL_ON }, withLevel(3));
        forceMissions(m, ['M16', 'M01', 'M02']);
        P.setFeatures(m, ALL_OFF);
        assert.ok(!m.save.missions.active.some((e) => e.id === 'M16'));
        assert.equal(m.save.missions.active.length, 3);
    });

    void test('completion commits XP immediately; duplicates do not double-reward; redraw only after the run', () => {
        const m = model();
        forceMissions(m, ['M01', 'M02', 'M03']);
        start(m);
        m.dirty = false;
        const effects = feed(m, [trick(1, 10), trick(2, 20), trick(3, 30)]);
        const done = effects.filter((e) => e.kind === 'missionComplete');
        assert.deepEqual(
            done.map((e) => [e.id, e.xp]),
            [['M01', 60]]
        );
        assert.equal(m.dirty, true, 'bridge must save now (progress never lost)');
        assert.equal(m.save.profile.xp, 60 + 50, 'mission + A01 committed before run end');
        assert.equal(feed(m, [trick(4, 40), trick(5, 50)]).filter((e) => e.kind === 'missionComplete').length, 0);
        assert.equal(m.save.missions.active[0].id, 'M01', 'no mid-run redraw');
        assert.equal(P.swapMission(m, 1).ok, false, 'no swap mid-run');
        const report = end(m);
        assert.deepEqual(report.completedMissions, ['M01']);
        assert.equal(report.xp.missions, 60);
        assert.equal(report.newMissions.length, 1);
        assert.notEqual(m.save.missions.active[0].id, 'M01');
        assert.ok(m.save.missions.done.includes('M01'));
    });

    void test('progress effects only when the shown integer changes', () => {
        const m = model();
        forceMissions(m, ['M06', 'M01', 'M03']);
        start(m);
        const speed = (s: number): GameEvent => ['speed:peak', { speed: s, t: s, x: s * 10 }];
        const a = feed(m, [speed(12.5)]).filter((e) => e.kind === 'missionProgress');
        const b = feed(m, [speed(12.9)]).filter((e) => e.kind === 'missionProgress');
        assert.equal(a.length, 1);
        assert.equal(b.length, 0);
        assert.equal(feed(m, [speed(16)]).filter((e) => e.kind === 'missionComplete').length, 1);
    });

    void test('biome-restricted missions only progress in their biome', () => {
        const save = withLevel(3);
        save.unlocks.biomes = [DUNES, CANYON, OASIS];
        const m = model({}, save);
        forceMissions(m, ['M13', 'M01', 'M02']);
        const low = (i: number): GameEvent => [
            'pickup',
            { kind: 'low', route: 'ground', points: 100, inChain: false, act: 0, t: i, x: i * 10 },
        ];
        start(m, 'libre', DUNES);
        feed(
            m,
            Array.from({ length: 10 }, (_, i) => low(i))
        );
        assert.equal(P.missionCards(m)[0].progress, 0);
        end(m);
        start(m, 'libre', OASIS);
        assert.equal(
            feed(
                m,
                Array.from({ length: 8 }, (_, i) => low(i))
            ).filter((e) => e.kind === 'missionComplete').length,
            1
        );
    });

    void test('swap is free, deterministic, and sends the mission to the back of the queue', () => {
        const a = model({}, createDefaultSave({ now, seed: 7 }));
        const b = model({}, createDefaultSave({ now, seed: 7 }));
        const first = a.save.missions.active[0].id;
        const swapA = P.swapMission(a, 0),
            swapB = P.swapMission(b, 0);
        assert.equal(swapA.ok, true);
        assert.deepEqual(swapA, swapB);
        assert.equal(swapA.previous, first);
        assert.notEqual(swapA.id, first);
        assert.deepEqual(a.save.missions.backOfQueue, [first]);
        for (let i = 0; i < 3; i++) {
            const result = P.swapMission(a, 0);
            assert.ok(result.ok);
            if (a.save.missions.backOfQueue.length < 4)
                assert.notEqual(result.id, first, 'back-of-queue is drawn last');
        }
    });

    void test('hints appear after 3 runs without progress; progress resets the counter', () => {
        const m = model();
        forceMissions(m, ['M09', 'M01', 'M02']);
        for (let i = 0; i < 3; i++) {
            start(m);
            end(m);
        }
        assert.ok(P.missionCards(m)[0].hint);
        start(m);
        feed(m, [trick(1, 10)]);
        end(m);
        assert.equal(P.missionCards(m)[1].hint, null);
        assert.equal(m.save.missions.active[1].idleRuns, 0);
    });

    void test('cumulative mission progress persists across runs and saves (M30 per biome)', () => {
        const save = withLevel(12);
        save.unlocks.biomes = [...Catalog.ORIGINAL_LEVEL_IDS];
        let m = model({}, save);
        forceMissions(m, ['M30', 'M01', 'M02']);
        const storage = createMemoryStorage();
        for (const id of [DUNES, CANYON, CANYON, OASIS]) {
            start(m, 'libre', id);
            feed(m, [bank(1, 50, 3)]);
            end(m);
            writeSave(storage, m.save, { now });
            m = model({}, load(storage, { now }).save);
        }
        assert.equal(P.missionCards(m)[0].progress, 3);
        start(m, 'libre', RUINS);
        const done = feed(m, [bank(1, 50, 3)]).filter((e) => e.kind === 'missionComplete');
        assert.deepEqual(
            done.map((e) => [e.id, e.xp, e.reward]),
            [['M30', 250, 'T4']]
        );
        assert.ok(m.save.cosmetics.owned.includes('T4'), 'reward granted on completion, not at run end');
    });

    void test('mission rewards and exhausted pool echoes (50 % XP, no item)', () => {
        const save = withLevel(12);
        const features = Catalog.resolveFeatures(undefined);
        save.missions.done = MISSIONS.filter((m) => Catalog.featuresAllow(m.requires, features)).map((m) => m.id);
        save.unlocks.biomes = [...Catalog.ORIGINAL_LEVEL_IDS];
        const m = model({}, save);
        const cards = P.missionCards(m);
        assert.equal(cards.length, 3);
        for (const card of cards) {
            assert.equal(card.echo, true);
            assert.ok(card.tier >= 2);
            assert.equal(card.reward, null);
            assert.equal(card.xp, Math.round(Catalog.MISSION_XP[card.tier] / 2));
        }
    });

    void test('sequence mission M25 (grind → clean landing) with the grind flag', () => {
        const m = model({ features: { grind: true } }, withLevel(7));
        forceMissions(m, ['M25', 'M01', 'M02']);
        start(m);
        const grindEnd = (t: number): GameEvent => [
            'grind:end',
            { railId: 'r', surface: 'lintel', length: 20, cadence: true, exit: 'hop', t, x: t * 10 },
        ];
        const landing = (t: number, kind: string): GameEvent => [
            'landing',
            { kind, route: 'ground', turns: 1, tricks: 1, airTime: 1, enteredSkyway: false, t, x: t * 10 },
        ];
        feed(m, [grindEnd(1), landing(2, 'ordinary'), landing(3, 'clean')]);
        assert.equal(P.missionCards(m)[0].progress, 0, 'the landing right after the grind must be clean');
        const done = feed(m, [grindEnd(10), landing(11, 'clean')]).filter((e) => e.kind === 'missionComplete');
        assert.equal(done[0]?.id, 'M25');
        end(m);
        assert.ok(m.save.cosmetics.owned.includes('O3'));
    });
});

void describe('Progression — unlocks', () => {
    void test('biomes: 1200 m in one run in the previous biome, openAll, never removed', () => {
        const m = model();
        assert.deepEqual(m.save.unlocks.biomes, [DUNES]);
        assert.equal(m.save.unlocks.biomes.includes(CANYON), false);
        start(m, 'libre', DUNES);
        const report = end(m, { distance: 1199 });
        assert.deepEqual(report.biomes, []);
        start(m, 'libre', DUNES);
        assert.deepEqual(end(m, { distance: 1250 }).biomes, [CANYON]);
        start(m, 'zen', CANYON);
        end(m, { distance: 5000 });
        assert.deepEqual(m.save.unlocks.biomes, [DUNES, CANYON], 'Zen never unlocks');
        assert.equal(P.setOption(m, 'openAll', false), false);
        const xp = m.save.profile.xp;
        assert.equal(P.setOption(m, 'openAll', true), true);
        assert.deepEqual(m.save.unlocks.biomes, Catalog.ORIGINAL_LEVEL_IDS);
        assert.ok(!m.save.unlocks.biomes.includes(LEVEL_IDS.finale), 'finale stays story-exclusive');
        assert.equal(m.save.profile.xp, xp, 'openAll grants no XP');
    });

    void test('grandfathering: a legacy best unlocks that biome and every earlier one', () => {
        const storage = createMemoryStorage({ [LEGACY_BEST_PREFIX + OASIS]: '90' });
        const loaded = load(storage, { now });
        assert.equal(loaded.status, 'migrated');
        const m = model({}, loaded.save);
        assert.deepEqual(m.save.unlocks.biomes, [DUNES, CANYON, OASIS]);
    });

    void test('level cosmetics, previewed sources, equip validation, unseen tracking', () => {
        const m = model({}, withLevel(4));
        assert.ok(['S2', 'B2', 'S3'].every((id) => m.save.cosmetics.owned.includes(id)));
        assert.ok(!m.save.cosmetics.owned.includes('S4'));
        assert.equal(P.equip(m, 'scarf', 'S3'), true);
        assert.equal(P.equip(m, 'scarf', 'S4'), false, 'not owned');
        assert.equal(P.equip(m, 'board', 'S2'), false, 'wrong slot');
        assert.equal(m.save.cosmetics.equipped.scarf, 'S3');
        assert.ok(!m.save.cosmetics.unseen.includes('S3'));
        const list = P.cosmeticList(model({ features: ALL_OFF }, withLevel(4)));
        assert.ok(!list.some((c) => c.id === 'S1'), 'voyage items hidden while voyage is off');
        assert.equal(list.find((c) => c.id === 'O3')?.source.type, 'level', 'O3 falls back to level 10 without grind');
        assert.equal(P.cosmeticList(m).find((c) => c.id === 'O3')?.source.type, 'mission');
        assert.ok(
            P.cosmeticList(m).some((c) => c.id === 'S1'),
            'voyage items listed by default'
        );
    });

    void test('O3 fallback is granted at level 10 when grind is not shipped', () => {
        assert.ok(model({ features: ALL_OFF }, withLevel(10)).save.cosmetics.owned.includes('O3'));
        assert.ok(!model({ features: { grind: true } }, withLevel(10)).save.cosmetics.owned.includes('O3'));
    });
});

void describe('Progression — Voyage', () => {
    void test('memories and chapters give first-time XP once; ending unlocks the finale; resetStory keeps rewards', () => {
        const m = model({ features: { voyage: true } });
        start(m, 'voyage', DUNES, 'ch1');
        const memory = (index: number, t: number): GameEvent => [
            'memory:found',
            { chapterId: 'ch1', index, memoryId: `ch1:m${index}`, t, x: t * 12 },
        ];
        const effects = feed(m, [
            memory(0, 10),
            memory(0, 11),
            memory(2, 30),
            ['chapter:end', { chapterId: 'ch1', memories: [true, false, true], seconds: 110, t: 110, x: 1230 }],
        ]);
        assert.deepEqual(
            effects.filter((e) => e.kind === 'memory').map((e) => e.xp),
            [30, 0, 30]
        );
        const chapter = effects.find((e) => e.kind === 'chapterComplete');
        assert.deepEqual([chapter?.xp, chapter?.first], [250, true]);
        assert.ok(effects.some((e) => e.kind === 'achievement' && e.id === 'A13'));
        assert.ok(effects.some((e) => e.kind === 'biome' && e.levelId === CANYON));
        assert.ok(effects.some((e) => e.kind === 'unlock' && e.id === 'S1'));
        const report = end(m, { distance: 1230, reason: 'arrival' });
        assert.equal(report.chapter, 'ch1');
        assert.equal(report.xp.mastery, 0);
        const xp = m.save.profile.xp;
        assert.equal(P.resetStory(m), true);
        assert.equal(m.save.story.chapters.ch1.done, false);
        start(m, 'voyage', DUNES, 'ch1');
        feed(m, [
            memory(0, 10),
            ['chapter:end', { chapterId: 'ch1', memories: [true, false, false], seconds: 100, t: 100, x: 1230 }],
        ]);
        const replay = end(m, { distance: 0 });
        assert.deepEqual(
            [replay.xp.chapter, replay.xp.memories, replay.xp.achievements],
            [0, 0, 0],
            'no double XP after « Nouveau voyage »'
        );
        assert.equal(m.save.profile.xp, xp + replay.xp.distance, 'only the capped distance XP of the ride');
        assert.ok(m.save.cosmetics.owned.includes('S1'), 'cosmetics kept');
        assert.ok(m.save.unlocks.biomes.includes(CANYON), 'biomes kept');
        start(m, 'voyage', LEVEL_IDS.finale, 'ch5');
        feed(m, [['chapter:end', { chapterId: 'ch5', memories: [false, false, false], seconds: 90, t: 90, x: 990 }]]);
        end(m);
        assert.ok(m.save.unlocks.biomes.includes(LEVEL_IDS.finale));
        assert.ok(m.save.cosmetics.owned.includes('O4'));
        assert.ok(m.save.achievements.A14);
    });

    void test('memory/chapter events are ignored outside Voyage', () => {
        const m = model({ features: { voyage: true } });
        start(m, 'libre');
        feed(m, [['chapter:end', { chapterId: 'ch1', memories: [true, true, true], seconds: 1, t: 1, x: 10 }]]);
        assert.equal(m.save.story.chapters.ch1.done, false);
    });
});

void describe('Progression — Voyage continuous descent (R2b)', () => {
    const memoryEvent = (chapterId: string, index: number, t: number, x: number): GameEvent => [
        'memory:found',
        { chapterId, index, memoryId: `${chapterId}:m${index}`, t, x },
    ];
    const chapterEnd = (chapterId: string, t: number, x: number, memories = [false, false, false]): GameEvent => [
        'chapter:end',
        { chapterId, memories, seconds: t, t, x },
    ];

    void test('one run ch1 → ch5: several chapter:end, unlocks, firstXp once, segment best times, arrival, finale, epilogue', () => {
        const m = model({ features: { voyage: true } });
        assert.deepEqual(
            P.storySnapshot(m).chapters.map((c) => c.unlocked),
            [true, false, false, false, false]
        );
        assert.equal(P.storySnapshot(m).resume, 'ch1');
        start(m, 'voyage', DUNES, 'ch1');
        const events: GameEvent[] = [];
        let t = 0,
            x = 2;
        CHAPTERS.forEach((chapter, i) => {
            for (let k = 0; k < chapter.memories; k++) events.push(memoryEvent(chapter.id, k, t + 5 + k, x + 50 + k));
            t += 100 + i;
            x += chapter.acts * 240;
            events.push(chapterEnd(chapter.id, t, x, [true, true, true]));
        });
        events.push(chapterEnd('ch2', 999, 99999)); // duplicate in the same run: ignored
        const effects = feed(m, events);
        const chapters = effects.filter((e) => e.kind === 'chapterComplete');
        assert.deepEqual(
            chapters.map((e) => e.chapterId),
            ['ch1', 'ch2', 'ch3', 'ch4', 'ch5']
        );
        assert.deepEqual(
            chapters.map((e) => e.xp),
            [250, 250, 250, 250, 400]
        );
        assert.deepEqual(
            chapters.map((e) => e.seconds),
            [100, 101, 102, 103, 104],
            'segment time, not run time'
        );
        assert.deepEqual(
            chapters.map((e) => e.next),
            ['ch2', 'ch3', 'ch4', 'ch5', null]
        );
        assert.equal(chapters[0].arrival, CHAPTERS[0].arrival);
        assert.equal(m.run?.levelId, LEVEL_IDS.finale, 'current level follows the chapters');
        assert.equal(effects.filter((e) => e.kind === 'epilogue').length, 1);
        assert.ok(effects.some((e) => e.kind === 'biome' && e.levelId === LEVEL_IDS.finale));
        const report = end(m, { reason: 'arrival', distance: x, t, x });
        assert.equal(report.reason, 'arrival');
        assert.deepEqual(
            [report.arrival, report.ending, report.epilogue, report.chapter, report.nextChapter],
            [true, true, true, 'ch5', null]
        );
        assert.equal(report.chapters.length, 5);
        assert.equal(report.xp.chapter, 1400);
        assert.equal(report.xp.memories, 15 * Catalog.MEMORY_XP);
        assert.ok(report.xp.distance <= Catalog.DISTANCE_XP_CAP);
        const story = P.storySnapshot(m);
        assert.ok(story.chapters.every((c) => c.unlocked && c.completed && c.memoriesFound === 3 && c.firstXp === 0));
        assert.deepEqual(
            story.chapters.map((c) => c.bestSeconds),
            [100, 101, 102, 103, 104]
        );
        assert.deepEqual(
            story.chapters.map((c) => c.runs),
            [1, 1, 1, 1, 1]
        );
        assert.deepEqual([story.complete, story.resume, story.endingSeen, story.memories], [true, null, true, 15]);
        assert.deepEqual(story.epilogue, { available: true, seen: false, text: Catalog.STORY.epilogue });
        assert.equal(story.ending, Catalog.STORY.ending);
        assert.equal(story.premise.length, 3);
        assert.ok(m.save.unlocks.biomes.includes(LEVEL_IDS.finale));
        assert.ok(m.save.achievements.A14 && m.save.achievements.A15);
        assert.equal(P.markEpilogueSeen(m), true);
        assert.equal(P.markEpilogueSeen(m), false);
        // Replay from ch4: no double XP, a faster ch4 improves the best, ch5 reached again.
        const xp = m.save.profile.xp;
        start(m, 'voyage', RUINS, 'ch4');
        const again = feed(m, [chapterEnd('ch4', 90, 2000), chapterEnd('ch5', 200, 3000)]);
        const replay = end(m, { reason: 'quit' });
        assert.deepEqual(
            again.filter((e) => e.kind === 'chapterComplete').map((e) => [e.xp, e.newBest, e.seconds]),
            [
                [0, true, 90],
                [0, false, 110],
            ]
        );
        assert.equal(m.save.story.chapters.ch4.bestSeconds, 90);
        assert.equal(m.save.story.chapters.ch5.bestSeconds, 104);
        assert.equal(replay.epilogue, false);
        assert.equal(m.save.profile.xp, xp + replay.xp.total);
        assert.equal(replay.xp.chapter + replay.xp.memories + replay.xp.mastery, 0);
    });

    void test('stopping mid-way saves reached chapters; resume/unlock; arrival safety net; resetStory keeps best times', () => {
        const m = model({ features: { voyage: true } });
        start(m, 'voyage', DUNES, 'ch1');
        feed(m, [chapterEnd('ch1', 80, 1202), memoryEvent('ch2', 1, 90, 1300)]);
        const report = end(m, { reason: 'quit', distance: 1500 });
        assert.deepEqual([report.chapter, report.nextChapter, report.arrival], ['ch1', 'ch2', false]);
        const story = P.storySnapshot(m);
        assert.deepEqual(
            story.chapters.map((c) => c.unlocked),
            [true, true, false, false, false]
        );
        assert.deepEqual(
            story.chapters.map((c) => c.runs),
            [1, 1, 0, 0, 0],
            'ch2 was ridden'
        );
        assert.deepEqual(story.chapters[1].memorySlots, [false, true, false]);
        assert.equal(story.resume, 'ch2');
        assert.equal(P.isChapterUnlocked(m, 'ch3'), false);
        // Index as start chapter; 'arrival' at the end of the final chapter completes it even without chapter:end.
        for (const id of ['ch2', 'ch3', 'ch4']) m.save.story.chapters[id].done = true;
        start(m, 'voyage', null, 4);
        assert.equal(m.run?.chapterId, 'ch5');
        const arrival = end(m, { reason: 'arrival', t: 120, x: 960 });
        assert.deepEqual([arrival.chapter, arrival.ending, arrival.chapters[0].seconds], ['ch5', true, 120]);
        assert.ok(m.save.story.endingSeen);
        assert.equal(P.storySnapshot(m).epilogue.available, false, 'epilogue needs all fifteen memories');
        P.resetStory(m);
        assert.equal(m.save.story.chapters.ch1.bestSeconds, 80);
        assert.equal(P.storySnapshot(m).resume, 'ch1');
    });

    void test('biome missions measure from their own segment in a multi-chapter run', () => {
        const m = model({ features: { voyage: true } }, withLevel(7));
        for (const id of ['ch1', 'ch2', 'ch3']) m.save.story.chapters[id].done = true;
        P.reconcile(m);
        forceMissions(m, ['M14']);
        start(m, 'voyage', OASIS, 'ch3');
        feed(m, [chapterEnd('ch3', 100, 1440), ['distance', { meters: 1500, t: 110, x: 1500 }]]);
        assert.equal(m.run?.missions[0].st.progress, 60, 'clean distance counted from the ruins segment start');
        end(m);
    });
});

void describe('Progression — determinism and integration with the bus', () => {
    function scriptedRun(seed: number) {
        const bus = createEventBus();
        const m = model({}, createDefaultSave({ now, seed }));
        const effects: string[] = [];
        bus.on(ANY, (payload, type) => {
            for (const e of P.applyEvent(m, type, payload as Payload))
                effects.push(e.kind === 'runReport' ? 'report' : `${e.kind}:${typeof e.id === 'string' ? e.id : ''}`);
        });
        const emit = (type: string, payload: unknown) => bus.emit(type, payload);
        emit('run:start', { mode: 'libre', levelId: DUNES, chapterId: null, t: 0, x: 2 });
        for (let i = 0; i < 12; i++) {
            const t = i * 5,
                x = 60 + i * 100;
            emit('landing', {
                kind: 'clean',
                route: 'ground',
                turns: 1 + (i % 3),
                tricks: 1,
                airTime: 1.2,
                enteredSkyway: false,
                t,
                x,
            });
            emit('trick', {
                kind: 'flip',
                turns: 1 + (i % 3),
                route: i % 2 ? 'skyway' : 'ground',
                inPassage: false,
                points: 250,
                multiplier: 1,
                t,
                x,
            });
            emit('pickup', {
                kind: 'guide',
                route: null,
                points: 50,
                inChain: true,
                act: Math.floor(x / 240),
                t,
                x: x + 1,
            });
            emit('combo:bank', {
                points: 700,
                multiplier: 1 + (i % 5),
                links: 6,
                tricks: 2,
                final: false,
                t: t + 2,
                x: x + 30,
            });
            emit('distance', { meters: (i + 1) * 100, t: t + 3, x: x + 40 });
        }
        emit('run:end', {
            reason: 'quit',
            distance: 1250,
            score: 1,
            coins: 12,
            seconds: 70,
            mastery: 1,
            bestBank: { multiplier: 5, points: 1 },
            t: 70,
            x: 1250,
        });
        return { effects, save: structuredClone(m.save) };
    }

    void test('same seed + same event script = same effects and save', () => {
        const a = scriptedRun(99),
            b = scriptedRun(99);
        assert.deepEqual(a.effects, b.effects);
        assert.deepEqual(a.save, b.save);
        assert.ok(a.effects.includes('report'));
        assert.ok(a.effects.indexOf('achievement:A01') < a.effects.indexOf('achievement:A02'));
    });

    void test('benchmark guard: 60k events with 3 missions + achievements stay far below a frame budget', () => {
        const m = model({ features: ALL_ON }, withLevel(12));
        start(m);
        const payloads = [
            trick(1, 10)[1],
            bank(1, 20, 2)[1],
            { meters: 100, t: 1, x: 100 },
            { kind: 'guide', route: null, points: 50, inChain: false, act: 0, t: 1, x: 30 },
        ];
        const types = ['trick', 'combo:bank', 'distance', 'pickup'];
        const began = performance.now();
        for (let i = 0; i < 60_000; i++) P.applyEvent(m, types[i & 3], payloads[i & 3]);
        const perEvent = (performance.now() - began) / 60_000;
        assert.ok(perEvent < 0.05, `${(perEvent * 1000).toFixed(2)} µs/event`);
    });
});

// ---------------------------------------------------------------- Save
void describe('Save', () => {
    void test('new player: default save, status new, nothing written by load', () => {
        const storage = createMemoryStorage();
        const result = load(storage, { now, random: () => 0.5 });
        assert.equal(result.status, 'new');
        assert.equal(result.save.v, SAVE_VERSION);
        assert.equal(result.save.seed, 0x80000000);
        assert.deepEqual(result.save.cosmetics.equipped, { outfit: 'O0', board: 'B0', scarf: 'S0', trail: 'T0' });
        assert.equal(storage.length, 0);
    });

    void test('migration v0 → v1 from legacy journey-best-<id> keys (manifest ids only)', () => {
        const storage = createMemoryStorage({
            [LEGACY_BEST_PREFIX + DUNES]: '1834',
            [LEGACY_BEST_PREFIX + CANYON]: 'garbage',
            [LEGACY_BEST_PREFIX + RUINS]: '-4',
            'journey-volume-music': '0.4',
        });
        const read: string[] = [];
        const spy = {
            ...storage,
            getItem: (key: string) => {
                read.push(key);
                return storage.getItem(key);
            },
        };
        const result = load(spy, { now, levelIds: [DUNES, CANYON, OASIS, RUINS] });
        assert.equal(result.status, 'migrated');
        assert.deepEqual(result.save.libre.best, { [DUNES]: 1834 });
        assert.deepEqual(
            read.filter((k) => k.startsWith(LEGACY_BEST_PREFIX)).sort(),
            [DUNES, CANYON, OASIS, RUINS].map((id) => LEGACY_BEST_PREFIX + id).sort()
        );
        assert.ok(!read.includes('journey-volume-music'), 'never scans other keys');
        const m = model({}, result.save);
        assert.deepEqual(m.save.unlocks.biomes, [DUNES, CANYON], '1834 m ≥ 1200 m in dunes unlocks the canyon');
        assert.deepEqual(readLegacyBests(null), {});
    });

    void test('roundtrip write → load and legacy mirror for rollback safety', () => {
        const storage = createMemoryStorage({ [LEGACY_BEST_PREFIX + DUNES]: '300' });
        const m = model({}, load(storage, { now }).save);
        start(m);
        end(m, { distance: 1500 });
        const written = writeSave(storage, m.save, { now });
        assert.equal(written.ok, true);
        assert.ok(written.bytes > 500 && written.bytes < 8000, `${written.bytes} bytes`);
        assert.equal(storage.getItem(LEGACY_BEST_PREFIX + DUNES), '1500');
        const again = load(storage, { now });
        assert.equal(again.status, 'loaded');
        assert.deepEqual(again.save, m.save);
        // An older client wrote a higher legacy best after rollback: merged by max.
        storage.setItem(LEGACY_BEST_PREFIX + DUNES, '2200');
        assert.equal(load(storage, { now }).save.libre.best[DUNES], 2200);
    });

    void test('corrupted save is backed up, then a fresh save recovers legacy data', () => {
        for (const raw of ['{"v":1,"profile":', '[1,2,3]', '{"profile":{"xp":10}}', 'null', '{"v":0}']) {
            const storage = createMemoryStorage({ [SAVE_KEY]: raw, [LEGACY_BEST_PREFIX + DUNES]: '640' });
            const result = load(storage, { now });
            assert.equal(result.status, 'recovered', raw);
            assert.equal(result.backupKey, BACKUP_KEY);
            const backup = JSON.parse(storage.getItem(BACKUP_KEY) as string);
            assert.equal(backup.raw, raw);
            assert.equal(backup.at, now());
            assert.equal(result.save.libre.best[DUNES], 640);
            assert.equal(storage.getItem(SAVE_KEY), raw, 'load never overwrites; the bridge writes later');
        }
    });

    void test('a newer version is refused: read-only session, never overwritten', () => {
        const future = JSON.stringify({ v: SAVE_VERSION + 1, profile: { xp: 5000, name: 'Ysé' }, newThing: { a: 1 } });
        const storage = createMemoryStorage({ [SAVE_KEY]: future });
        const result = load(storage, { now });
        assert.equal(result.status, 'readonly');
        assert.equal(result.readOnly, true);
        assert.equal(result.save.profile.xp, 5000, 'best-effort in-memory view');
        assert.equal(writeSave(storage, result.save, { now, readOnly: true }).status, 'readonly');
        assert.equal(
            writeSave(storage, createDefaultSave({ now }), { now }).status,
            'newer',
            'another tab upgraded: refuse'
        );
        assert.equal(storage.getItem(SAVE_KEY), future);
        assert.throws(() => migrateSave({ v: SAVE_VERSION + 1 }), RangeError);
    });

    void test('migrations chain in order; broken or missing migrations throw', () => {
        const migrations: Record<number, (s: UnknownRecord) => UnknownRecord> = {
            1: (s) => ({ ...s, v: 2, added: true }),
            2: (s) => ({ ...s, v: 3, moved: s.added }),
        };
        const { save, steps } = migrateSave({ v: 1, profile: {} }, migrations, 3);
        assert.equal(steps, 2);
        assert.deepEqual([save.v, save.moved], [3, true]);
        assert.throws(() => migrateSave({ v: 1 }, { 1: (s: UnknownRecord) => ({ ...s, v: 5 }) }, 3), TypeError);
        assert.throws(() => migrateSave({ v: 1 }, {}, 2), /missing migration/);
    });

    void test('storage unavailable or throwing: in-memory session, no crash', () => {
        assert.equal(load(null, { now }).status, 'unavailable');
        const throwing = {
            getItem() {
                throw new Error('SecurityError');
            },
            setItem() {
                throw new Error('QuotaExceeded');
            },
        };
        const result = load(throwing, { now });
        assert.equal(result.status, 'unavailable');
        assert.equal(writeSave(throwing, result.save, { now }).status, 'error');
        assert.equal(writeSave(null, result.save).status, 'unavailable');
    });

    void test('sanitize clamps numbers, drops unknown ids, fixes equipment and recomputes level from xp', () => {
        const save = sanitizeSave(
            {
                v: 1,
                seed: -3,
                profile: { xp: 450.9, level: 19, name: '   ' + 'x'.repeat(40) },
                unlocks: { biomes: ['nowhere', CANYON, CANYON], openAll: 'yes' },
                libre: { best: { [DUNES]: 1e12, 'Bad Id!': 50, [CANYON]: -1 }, bestCombo: { [DUNES]: 9 } },
                missions: {
                    active: [
                        { id: 'M99' },
                        { id: 'M01', idleRuns: -2 },
                        { id: 'M01' },
                        { id: 'M02' },
                        { id: 'M03' },
                        { id: 'M04' },
                    ],
                    done: ['M05', 'nope'],
                    cumul: { M30: { progress: 2, set: [DUNES, DUNES, { evil: 1 }] }, M01: { progress: 1 } },
                },
                achievements: { A01: 'x', Z99: 1 },
                cosmetics: { owned: ['S4', 'ZZ'], equipped: { scarf: 'S9', board: 'S4', trail: 'T0' }, unseen: ['S9'] },
                stats: { runs: 'many', distance: Infinity, trickKinds: ['flip', 'moonwalk'] },
                story: {
                    chapters: { ch1: { done: true, memories: [true, 'x', true, true] } },
                    claimed: ['ch1', 'hack'],
                },
            },
            { now, random: () => 0.1 }
        );
        assert.equal(save.profile.xp, 450);
        assert.equal(save.profile.level, 3);
        assert.equal(save.profile.name, 'x'.repeat(24));
        assert.ok(save.seed > 0);
        assert.deepEqual(save.unlocks, { biomes: [DUNES, CANYON], openAll: false });
        assert.deepEqual(save.libre.best, { [DUNES]: 1e7 });
        assert.deepEqual(save.libre.bestCombo, { [DUNES]: 5 });
        assert.deepEqual(
            save.missions.active.map((e) => e.id),
            ['M01', 'M02', 'M03']
        );
        assert.equal(save.missions.active[0].idleRuns, 0);
        assert.deepEqual(save.missions.done, ['M05']);
        assert.deepEqual(Object.keys(save.missions.cumul), ['M30']);
        assert.deepEqual(save.missions.cumul.M30.set, [DUNES]);
        assert.deepEqual(save.achievements, { A01: 0 });
        assert.deepEqual(save.cosmetics.owned, ['S0', 'B0', 'T0', 'O0', 'S4']);
        assert.deepEqual(save.cosmetics.equipped, { outfit: 'O0', board: 'B0', scarf: 'S0', trail: 'T0' });
        assert.deepEqual(save.cosmetics.unseen, []);
        assert.equal(save.stats.runs, 0);
        assert.equal(save.stats.distance, 0);
        assert.deepEqual(save.stats.trickKinds, ['flip']);
        assert.deepEqual(save.story.chapters.ch1, {
            done: true,
            memories: [true, false, true],
            runs: 0,
            bestSeconds: 0,
        });
        assert.deepEqual(save.story.claimed, ['ch1']);
        assert.equal(Object.keys(save.story.chapters).length, 5);
    });
});

// ---------------------------------------------------------------- MetaBridge (R2)
void describe('MetaBridge', async () => {
    const { createMetaBridge, LIVE_FEATURES, NOTICE_INTERVAL, SAVE_INTERVAL } =
        await import('../../Scripts/journey/runtime/MetaBridge.ts');

    // Fake clock + timers + event target; a counting storage.
    function harness(options: { initial?: Record<string, unknown>; bridge?: MetaBridgeOptions } = {}) {
        let clock = 0,
            nextId = 1;
        const timers = new Map<number, { fn: () => void; at: number }>();
        const listeners = new Map<string, () => void>();
        const target: MetaTarget = {
            addEventListener: (type, fn) => listeners.set(type, fn),
            removeEventListener: (type) => listeners.delete(type),
        };
        const storage = createMemoryStorage(options.initial ?? {});
        let writes = 0;
        const setItem = storage.setItem;
        storage.setItem = (key: string, value: unknown) => {
            if (key === SAVE_KEY) writes++;
            setItem(key, value);
        };
        const metas: unknown[] = [],
            notices: { message: string; at: number }[] = [];
        const state = {
            events: createEventBus(),
            level: { id: DUNES },
            x: 2,
            score: 0,
            coins: 0,
            mastery: 0,
            finalCombo: null,
            mode: 'libre',
        } as unknown as JourneyState & { events: ReturnType<typeof createEventBus> };
        const bridge = createMetaBridge(state, {
            storage,
            target,
            clock: now,
            random: () => 0.25,
            now: () => clock,
            setTimeout: (fn, ms) => {
                const id = nextId++;
                timers.set(id, { fn, at: clock + ms });
                return id as unknown as TimerHandle;
            },
            clearTimeout: (id) => {
                timers.delete(id as unknown as number);
            },
            onMeta: (snap) => metas.push(snap),
            onNotice: (message) => notices.push({ message, at: clock }),
            ...options.bridge,
        });
        const advance = (ms: number) => {
            const deadline = clock + ms;
            for (;;) {
                const due = [...timers].filter(([, t]) => t.at <= deadline).sort((a, b) => a[1].at - b[1].at)[0];
                if (!due) break;
                timers.delete(due[0]);
                clock = due[1].at;
                due[1].fn();
            }
            clock = deadline;
        };
        const report = (reason?: string) => {
            const result = bridge.endRun(reason);
            assert.ok(result);
            return result;
        };
        return {
            state,
            bridge,
            report,
            storage,
            metas,
            notices,
            listeners,
            advance,
            writes: () => writes,
            emit: (t: string, p: unknown) => state.events.emit(t, p),
        };
    }
    const flip = (t: number, x: number) => ({
        kind: 'flip',
        turns: 1,
        route: 'ground',
        inPassage: false,
        points: 250,
        multiplier: 1,
        t,
        x,
    });

    void test('subscribes to state.events, enables grind/grab/glide/voyage, run lifecycle returns a report', () => {
        const h = harness();
        const { grind, grab, glide, voyage, obstacles, reverse } = h.bridge.model.features;
        assert.deepEqual({ grind, grab, glide, voyage, obstacles, reverse }, LIVE_FEATURES);
        assert.deepEqual([obstacles, reverse], [true, true]);
        assert.equal(h.state.events.listenerCount('*'), 1);
        const seen: unknown[] = [];
        h.state.events.on('run:start', (p) => seen.push(['start', (p as Payload).mode, (p as Payload).levelId]));
        h.state.events.on('run:end', (p) => seen.push(['end', (p as Payload).reason, (p as Payload).distance]));
        forceMissions(h.bridge.model, ['M01', 'M02', 'M03']);
        h.bridge.startRun('libre', DUNES);
        assert.equal(h.bridge.inRun, true);
        for (let i = 0; i < 3; i++) h.emit('trick', flip(i, 100 + i));
        h.state.x = 1234.7;
        h.state.mastery = 1;
        const report = h.report();
        assert.deepEqual(seen, [
            ['start', 'libre', DUNES],
            ['end', 'quit', 1234],
        ]);
        assert.equal(report.distance, 1234);
        assert.deepEqual(report.completedMissions, ['M01']);
        assert.equal(report.xp.mastery, 20);
        assert.equal(report.xp.distance, 49);
        assert.equal(h.bridge.endRun(), null, 'endRun is idempotent');
        assert.equal(h.bridge.snapshot().profile.xp, report.xpAfter);
    });

    void test('saves are throttled to ≤1/s, in-run only on important effects, flushed on pagehide', () => {
        const h = harness();
        forceMissions(h.bridge.model, ['M01', 'M02', 'M03']);
        h.bridge.startRun('libre', DUNES);
        h.emit('pickup', { kind: 'guide', route: null, points: 50, inChain: false, act: 0, t: 1, x: 20 });
        h.advance(5000);
        assert.equal(h.writes(), 0, 'plain progress never writes during a run');
        for (let i = 0; i < 3; i++) h.emit('trick', flip(2 + i, 50 + i)); // M01 complete + A01
        assert.equal(h.writes(), 1, 'mission completion saves at once');
        h.bridge.endRun();
        assert.equal(h.writes(), 1, 'run end within 1 s waits for the throttle');
        h.advance(SAVE_INTERVAL - 1);
        assert.equal(h.writes(), 1);
        h.advance(1);
        assert.equal(h.writes(), 2);
        const saved = JSON.parse(h.storage.getItem(SAVE_KEY) as string);
        assert.equal(saved.stats.runs, 1);
        assert.ok(Number(h.storage.getItem(LEGACY_BEST_PREFIX + DUNES)) >= 0);
        h.bridge.startRun('libre', DUNES);
        h.emit('pickup', { kind: 'guide', route: null, points: 50, inChain: false, act: 0, t: 1, x: 20 });
        h.bridge.model.dirty = true;
        h.listeners.get('pagehide')?.();
        assert.equal(h.writes(), 3, 'pagehide flushes synchronously');
    });

    void test('notices ≤1 per 4 s, queue capped, dropped at run end; onMeta throttled', () => {
        const h = harness();
        forceMissions(h.bridge.model, ['M01', 'M02', 'M03']);
        h.bridge.startRun('libre', DUNES);
        const baseMeta = h.metas.length;
        // Same step burst: M01 complete + first-trick achievement(s) + progress ticks.
        for (let i = 0; i < 6; i++) h.emit('trick', flip(i, 10 + i));
        for (let i = 0; i < 2; i++)
            h.emit('route:enter', { route: 'skyway', act: i, via: 'ramp', t: 7 + i, x: 300 + i });
        h.advance(100);
        assert.ok(h.metas.length - baseMeta <= 1, 'onMeta is throttled during the run');
        assert.equal(h.notices.length, 1, 'one notice at once, the rest queued');
        h.advance(NOTICE_INTERVAL * 5);
        assert.ok(
            h.notices.length >= 2 && h.notices.length <= 3,
            `queued notices: ${h.notices.map((n) => n.message).join(',')}`
        );
        const times = h.notices.map((n) => n.at);
        for (let i = 1; i < times.length; i++)
            assert.ok(times[i] - times[i - 1] >= NOTICE_INTERVAL, `notice spacing ${times[i] - times[i - 1]}`);
        h.bridge.endRun();
        const count = h.notices.length;
        h.emit('trick', flip(40, 400));
        h.advance(NOTICE_INTERVAL * 3);
        assert.equal(h.notices.length, count, 'no notice outside a run');
        assert.equal((h.metas.at(-1) as { inRun: boolean }).inRun, false, 'run end pushes meta immediately');
    });

    void test('Zen is inert through the bridge and never notifies', () => {
        const h = harness();
        h.bridge.startRun('zen', DUNES);
        for (let i = 0; i < 5; i++) h.emit('trick', flip(i, 10 + i));
        h.advance(NOTICE_INTERVAL * 3);
        h.state.x = 3000;
        const report = h.report();
        assert.equal(report.mode, 'zen');
        assert.equal(report.xp.total, 0);
        assert.equal(h.notices.length, 0);
        assert.equal(h.bridge.model.save.libre.best[DUNES] ?? 0, 0);
    });

    void test('commands: swapMission by id, equip, setFlag; refused mid-run; dispose ends the run and unsubscribes', () => {
        const h = harness();
        const first = h.bridge.snapshot().missions[0].id;
        const swapped = h.bridge.swapMission(first);
        assert.equal(swapped.ok, true);
        assert.equal((h.metas.at(-1) as { missions: { id: string }[] }).missions[0].id, swapped.id);
        assert.equal(h.bridge.swapMission('nope').ok, false);
        assert.equal(h.bridge.equip('scarf', 'S0'), true);
        assert.equal(h.bridge.equip('scarf', 'S9'), false, 'not owned');
        assert.equal(h.bridge.setFlag('voyage', true), true);
        assert.equal(h.bridge.snapshot().features.voyage, true);
        assert.equal(h.bridge.setFlag('bogus', true), false);
        h.bridge.startRun('libre', DUNES);
        assert.equal(h.bridge.swapMission(0).ok, false);
        assert.equal(h.bridge.setFlag('reverse', false), false, 'refused mid-run');
        h.state.x = 600;
        h.bridge.dispose();
        assert.equal(h.state.events.listenerCount('*'), 0);
        assert.equal(h.listeners.size, 0);
        assert.equal(
            JSON.parse(h.storage.getItem(SAVE_KEY) as string).stats.runs,
            1,
            'dispose finishes and flushes the run'
        );
        h.bridge.dispose();
    });

    void test('Voyage through the bridge: start chapter from state.voyage, chapter saved mid-run, arrival flag, snapshot', () => {
        const h = harness();
        assert.equal(h.bridge.snapshot().story.enabled, true);
        h.state.mode = 'voyage';
        h.state.voyage = { chapterIndex: 0, startChapter: 'ch1' };
        const seen: unknown[] = [];
        h.state.events.on('run:start', (p) =>
            seen.push([(p as Payload).mode, (p as Payload).chapterId, (p as Payload).levelId])
        );
        assert.deepEqual(h.bridge.startRun('voyage', DUNES), { mode: 'voyage', levelId: DUNES, chapterId: 'ch1' });
        assert.deepEqual(seen, [['voyage', 'ch1', DUNES]]);
        const writes = h.writes();
        h.emit('chapter:end', { chapterId: 'ch1', memories: [true, false, false], seconds: 95, t: 95, x: 1202 });
        assert.ok(h.writes() > writes, 'chapter progress is saved mid-run');
        h.advance(NOTICE_INTERVAL * 4);
        const messages = h.notices.map((n) => n.message);
        // The story layer voices chapters and memories; the bridge only adds words, never numbers.
        assert.ok(!messages.some((m) => /CHAPITRE|SOUVENIR/.test(m)), messages.join(' | '));
        assert.ok(messages.includes("UN HORIZON S'OUVRE · LES FALAISES ROSES"), messages.join(' | '));
        assert.ok(
            messages.every((m) => !/\d/.test(m)),
            `Voyage notices carry no numbers: ${messages.join(' | ')}`
        );
        h.state.voyageArrived = true;
        const report = h.report();
        assert.equal(report.reason, 'arrival', "'quit' is upgraded when state.voyageArrived");
        const chapters = h.bridge.snapshot().story.chapters;
        assert.deepEqual([chapters[0].completed, chapters[0].bestSeconds, chapters[1].unlocked], [true, 95, true]);
        assert.equal(h.bridge.resetStory(), true);
        assert.equal(h.bridge.isChapterUnlocked('ch2'), false);
    });

    void test('external run:end (e.g. arrival) finishes the run; endRun then returns that report', () => {
        const h = harness();
        h.bridge.startRun('libre', DUNES);
        h.emit('run:end', {
            reason: 'arrival',
            distance: 900,
            score: 0,
            coins: 0,
            seconds: 60,
            mastery: 0,
            bestBank: { multiplier: 0, points: 0 },
            t: 60,
            x: 900,
        });
        assert.equal(h.bridge.inRun, false);
        const report = h.report();
        assert.equal(report.reason, 'arrival');
        assert.equal(report.distance, 900);
        assert.equal(h.bridge.endRun(), null);
    });
});

// ---------------------------------------------------------------- R4 attainability
// Every goal must be reachable with the events Simulation really emits (payload
// fields = EVENT_CONTRACT, checked against the real step() in journey-features)
// and with the gameplay numbers (small pure simulations on the real levels).
void describe('R4 — attainability against the gameplay numbers', async () => {
    const { readFile } = await import('node:fs/promises');
    const F = await import('../../Scripts/journey/Features.ts');
    const W = await import('../../Scripts/journey/WorldSequence.ts');
    const { terrainHeight, terrainSlope } = await import('../../Scripts/journey/Terrain.ts');
    const { noticeFor } = await import('../../Scripts/journey/runtime/MetaBridge.ts');
    const IDS = Catalog.ORIGINAL_LEVEL_IDS;
    const levels = Object.fromEntries(
        await Promise.all(
            IDS.map(async (id) => [
                id,
                JSON.parse(
                    await readFile(
                        new URL(
                            `../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/${id}.json`,
                            import.meta.url
                        ),
                        'utf8'
                    )
                ),
            ])
        )
    );
    const DT = 1 / 120,
        TAU = Math.PI * 2;
    const SPIN_RATE = 7.4,
        SPIN_DELAY = 0.23; // Simulation step(): air rotation while held
    const SPEED_PEAKS = [16, 20, 24]; // Simulation speedEvents()
    const airForTurns = (turns: number) => SPIN_DELAY + (turns * TAU - 0.5) / SPIN_RATE;
    interface Range {
        min?: number;
    }
    interface WhereView {
        kind?: string;
        turns?: Range;
        length?: Range;
        seconds?: Range;
    }
    const viewOf = (where: Where | undefined) => where as WhereView | undefined;
    type GoalRow = [string, readonly string[] | undefined, Goal];
    const goals = (): GoalRow[] => [
        ...MISSIONS.map((m): GoalRow => [m.id, m.requires, asGoal(m.goal)]),
        ...ACHIEVEMENTS.filter((a) => a.goal).map((a): GoalRow => [a.id, a.requires, asGoal(a.goal)]),
    ];
    const enabled = Catalog.resolveFeatures(undefined);

    void test('goals only read contract fields, and require the flag of every gated event they use', () => {
        for (const [id, requires, goal] of goals()) {
            // Flow V4: `on` may list several types; 'time' reads only the common t.
            const steps: [string, Where | undefined][] =
                goal.eval === 'sequence'
                    ? (goal.steps ?? []).map((s): [string, Where | undefined] => [s.type, s.where])
                    : goal.eval === 'cleanDistance'
                      ? (goal.faults ?? []).map((f): [string, Where | undefined] => [f.type, f.where])
                      : goal.eval === 'time'
                        ? []
                        : ([goal.on].flat() as string[]).map((type): [string, Where | undefined] => [type, goal.where]);
            for (const [type, where] of steps) {
                const contract = CONTRACT[type];
                assert.ok(contract, `${id}: ${type}`);
                const fields = new Set([...contract.fields, ...(contract.optional ?? []), 't', 'x']);
                for (const key of Object.keys(where ?? {})) assert.ok(fields.has(key), `${id}: ${type}.${key}`);
                if (goal.eval !== 'sequence' && goal.eval !== 'cleanDistance') {
                    for (const key of [goal.field, goal.sum].filter((name): name is string => Boolean(name))) {
                        if (goal.eval !== 'perBiome') assert.ok(fields.has(key), `${id}: ${type}.${key}`);
                    }
                }
                if (contract.flag && contract.flag !== 'voyage')
                    assert.ok(requires?.includes(contract.flag), `${id} needs ${contract.flag}`);
            }
            if (goal.on === 'speed:peak')
                assert.ok(SPEED_PEAKS.includes(goal.target), `${id}: speed:peak only reports ${SPEED_PEAKS.join(',')}`);
            if (goal.where?.kind === 'grab' || goal.steps?.some((step) => step.where?.kind === 'grab'))
                assert.ok(requires?.includes('grab'), id);
        }
    });

    // Flow V4: V1's pumped / perfect launches reach triples and quadruples (the V3
    // expert bot lands 4 turns; journey-progression rides it): they are tier ≥ 3
    // missions and achievements only. Plain charged deck launches still cap below a triple.
    void test('flips: a clean double needs 1.86 s of air (deck launches give it in every biome); triples only in expert goals', () => {
        assert.ok(Math.abs(airForTurns(2) - 1.86) < 0.01 && Math.abs(airForTurns(3) - 2.71) < 0.01);
        const deck = (level: Level, x: number) => W.skywayHeight(level, x, terrainHeight(level, x));
        for (const id of IDS) {
            const level = levels[id];
            let doubles = 0,
                maxAir = 0;
            for (let act = 1; act <= 6; act++)
                for (let local = 90; local < 170; local += 4)
                    for (const speed of [11, 15]) {
                        let x = act * 240 + local;
                        const slope = ((deck(level, x + 0.25) ?? 0) - (deck(level, x - 0.25) ?? 0)) * 2;
                        let y = (deck(level, x) ?? 0) + 0.45,
                            vy = W.launchVelocity(speed, slope, 1, slope),
                            t = 0;
                        const v = W.launchSpeed(speed, 1);
                        for (;;) {
                            const previous = y;
                            x += v * DT;
                            vy -= 20 * DT;
                            y += vy * DT;
                            t += DT;
                            const d = deck(level, x);
                            const surface =
                                d !== null && previous >= d + 0.45
                                    ? Math.max(d, terrainHeight(level, x))
                                    : terrainHeight(level, x);
                            if (y <= surface + 0.45) break;
                        }
                        maxAir = Math.max(maxAir, t);
                        if (t >= airForTurns(2)) doubles++;
                    }
            assert.ok(doubles >= 6, `${id}: charged deck launches with double air (${doubles})`);
            assert.ok(maxAir < airForTurns(3), `${id}: max air ${maxAir.toFixed(2)} s`);
        }
        for (const [id, , goal] of goals()) {
            const wheres = [viewOf(goal.where), ...(goal.steps ?? []).map((step) => viewOf(step.where))];
            const mission = Catalog.missionById(id);
            for (const where of wheres)
                assert.ok(
                    !((where?.turns?.min ?? 0) > 2) || !mission || mission.tier >= 3,
                    `${id} asks for ${where?.turns?.min} turns`
                );
        }
    });

    void test('grind length goals fit the placed rails; glide goals fit canonical wing lines', () => {
        const lengthGoals = goals()
            .map(([id, , goal]): [string, number] => [id, viewOf(goal.where)?.length?.min ?? 0])
            .filter(([, min]) => min > 0);
        assert.ok(lengthGoals.length >= 1);
        const longest: Record<string, number> = {};
        for (const id of IDS) {
            longest[id] = 0;
            for (let act = 1; act <= 20; act++)
                for (const rail of F.actFeatures(levels[id], act).rails) {
                    longest[id] = Math.max(longest[id], rail.length - F.RAIL_ENTRY_MARGIN);
                }
        }
        for (const [id, min] of lengthGoals) {
            assert.ok(
                Object.values(longest).filter((value) => value >= min).length >= 2,
                `${id}: ${min} m vs ${JSON.stringify(longest)}`
            );
        }
        // Tap jump 4 u before the column, new press on entry, wing held until touchdown.
        const glides: number[] = [];
        for (const id of IDS) {
            const level = levels[id];
            for (let act = 3; act <= 14; act++)
                for (const thermal of F.actFeatures(level, act).thermals) {
                    let x = thermal.x0 - 4,
                        speed = 9,
                        y = terrainHeight(level, x) + 0.45;
                    let vy = W.launchVelocity(speed, terrainSlope(level, x), 0),
                        wing = false,
                        seconds = 0;
                    for (let i = 0; i < 120 * 20; i++) {
                        const inside = x >= thermal.x0 && x <= thermal.x1;
                        if (!wing && inside && y <= thermal.top) wing = true;
                        if (wing) {
                            speed = F.wingSpeed(speed, inside, DT);
                            vy = F.wingVertical(vy, inside, inside ? F.thermalLift(thermal, y) : 0, DT);
                            seconds += DT;
                        } else vy -= 20 * DT;
                        x += speed * DT;
                        y += vy * DT;
                        if (y <= terrainHeight(level, x) + 0.45 && vy <= 0) break;
                    }
                    glides.push(seconds);
                }
        }
        glides.sort((a, b) => a - b);
        const median = glides[Math.floor(glides.length / 2)];
        const single = Math.max(
            ...goals().map(([, , g]) => (g.on === 'glide:end' && viewOf(g.where)?.seconds?.min) || 0)
        );
        const total = Math.max(
            ...goals().map(([, , g]) => (g.on === 'glide:end' && g.sum === 'seconds' && g.target) || 0)
        );
        assert.ok(median >= 4.5 && median <= 8, `median glide ${median.toFixed(1)} s`);
        assert.ok(
            total > median && total <= 2 * median + 0.5,
            `sum ${total} s ≈ two glides (median ${median.toFixed(1)})`
        );
        assert.ok(glides.filter((s) => s >= single).length >= 3, `single glide ${single} s reached by a good line`);
        assert.ok(glides[glides.length - 1] < single * 1.6, 'and it stays a feat');
    });

    // Flow V1: the tier-I line is now a rider who simply keeps diving (holds, never
    // jumps, Voyage profile = the Libre one with the 7.2 floor): it reaches the goal
    // within the stated clean-landing margin.
    void test('tier I speed goal: diving without jumping peaks near it, one or two clean landings (+2 m/s) reach it', () => {
        const target = missionOf('M06').goal.target;
        for (const id of IDS) {
            let x = 2,
                v = 8,
                max = 0;
            while (x < 1500) {
                v = W.nextTravelSpeed(v, terrainSlope(levels[id], x), true, DT, true, W.VOYAGE_FLOW);
                x += v * DT;
                max = Math.max(max, v);
            }
            assert.ok(max + 4 >= target, `${id}: passive peak ${max.toFixed(1)} m/s`);
        }
    });

    void test('new tier-IV lines: M29 double through a folded wing, A03 grab + double on one jump, A17 at 20 m', () => {
        const m = model({}, withLevel(12));
        forceMissions(m, ['M29', 'M02', 'M05']);
        start(m);
        const glideEnd = (t: number): GameEvent => ['glide:end', { seconds: 3.2, distance: 30, t, x: t * 10 }];
        const flip = (t: number, turns: number, extra?: Payload) => trick(t, t * 10, { turns, ...extra });
        feed(m, [glideEnd(10), flip(11, 1)]);
        feed(m, [glideEnd(20), flip(23, 2)]);
        assert.equal(P.missionCards(m)[0].progress, 0, 'single turn, or too late after the fold');
        const done = feed(m, [glideEnd(30), flip(31.1, 2)]).filter((e) => e.kind === 'missionComplete');
        assert.deepEqual(
            done.map((e) => [e.id, e.reward]),
            [['M29', 'S8']]
        );
        feed(m, [flip(40, 2), trick(41, 410, { kind: 'grab', turns: 0 })]);
        assert.equal(m.save.achievements.A03, undefined, 'grab on another landing');
        feed(m, [flip(50, 2), trick(50, 500, { kind: 'grab', turns: 0 })]);
        assert.ok(m.save.achievements.A03);
        feed(m, [
            ['grind:end', { railId: 9, surface: 'lintel', length: 19.5, cadence: false, exit: 'end', t: 60, x: 600 }],
        ]);
        assert.equal(m.save.achievements.A17, undefined);
        feed(m, [
            ['grind:end', { railId: 10, surface: 'lintel', length: 23.4, cadence: false, exit: 'end', t: 70, x: 700 }],
        ]);
        assert.ok(m.save.achievements.A17);
        end(m);
        assert.ok(m.save.cosmetics.owned.includes('S8'));
    });

    void test('save compatibility: ids unchanged, a pre-R4 save keeps its fallback O3 and its active missions', () => {
        const old = withLevel(10);
        old.cosmetics.owned.push('O3');
        old.missions.active = [
            { id: 'M29', best: 0, idleRuns: 2, done: false, echo: false },
            { id: 'M17', best: 6, idleRuns: 0, done: false, echo: false },
        ];
        const storage = createMemoryStorage();
        writeSave(storage, old, { now });
        const m = model({}, load(storage, { now }).save);
        assert.ok(m.save.cosmetics.owned.includes('O3'), 'unlocks never go away');
        assert.deepEqual(
            m.save.missions.active.slice(0, 2).map((e) => e.id),
            ['M29', 'M17']
        );
        assert.equal(P.missionCards(m)[1].best, 6, 'old best kept, below the new 10 s target');
        assert.equal(m.save.missions.active.length, 3, 'free slot refilled');
    });

    void test('bridge notices: Libre shows XP; Voyage and Zen words only; memories and chapters left to the story layer', () => {
        const mission = { kind: 'missionComplete', xp: 100, echo: false };
        assert.equal(noticeFor(mission), 'MISSION ACCOMPLIE · +100 XP');
        assert.equal(noticeFor(mission, { words: true }), 'MISSION ACCOMPLIE');
        assert.equal(noticeFor({ ...mission, echo: true, xp: 50 }, { words: true }), 'ÉCHO ACCOMPLI');
        assert.equal(noticeFor({ kind: 'memory', first: true }), null);
        assert.equal(noticeFor({ kind: 'chapterComplete' }), null);
        assert.equal(noticeFor({ kind: 'biome', levelId: RUINS }), "UN HORIZON S'OUVRE · LES ARCHES DE LUNE");
        assert.equal(noticeFor({ kind: 'biome', levelId: RUINS }, { quiet: true }), null);
    });

    void test('French copy: short, no arrows, consistent route names', () => {
        for (const mission of MISSIONS) {
            assert.ok(mission.text.length <= 60, `${mission.id}: ${mission.text.length}`);
            assert.ok(mission.hint.length <= 110, `${mission.id} hint: ${mission.hint.length}`);
            assert.ok(!/→|voie (haute|basse)|rebord/.test(mission.text + mission.hint), mission.id);
        }
        for (const achievement of ACHIEVEMENTS) {
            assert.ok(!/→|voie (haute|basse)/.test(achievement.text), achievement.id);
            assert.ok(achievement.text.endsWith('.'), achievement.id);
        }
        assert.ok(enabled.grind && enabled.grab && enabled.glide && enabled.voyage);
    });
});

void describe('Cumulative missions', () => {
    void test('a stored cumulative goal state gets defined transient fields, so streak goals never produce NaN', () => {
        const m = model();
        forceMissions(m, ['M15']);
        const run = P.beginRun(m, { mode: 'voyage' });
        const running = run.missions[0];
        assert.equal(running.st.streak, 0);
        assert.equal(running.st.cursor, 0);
        const goal: Goal = { on: 'act:end', eval: 'streak', target: 3 };
        assert.equal(P.stepGoal(goal, running.st, 'act:end', {}), true);
        assert.equal(running.st.progress, 1);
        assert.ok(Number.isFinite(running.st.progress));
    });
});
