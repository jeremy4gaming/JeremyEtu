// H2-008 — pure meta progression: missions (draw, tiers, progress, swaps, rewards) and cumulative goals.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import * as Catalog from '../../Scripts/journey/meta/Catalog.ts';
import * as P from '../../Scripts/journey/meta/Progression.ts';
import type { Goal } from '../../Scripts/journey/meta/Progression.ts';
import { createDefaultSave, createMemoryStorage, writeSave } from '../../Scripts/journey/meta/Save.ts';
import {
    ALL_OFF,
    ALL_ON,
    CANYON,
    DUNES,
    MISSIONS,
    OASIS,
    RUINS,
    bank,
    end,
    feed,
    forceMissions,
    load,
    missionOf,
    model,
    now,
    start,
    trick,
    withLevel,
} from './journey-meta-helpers.ts';
import type { GameEvent } from './journey-meta-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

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
        const cases: [number, number][] = [
            [3, 2],
            [7, 3],
            [12, 4],
        ];
        for (const [level, tier] of cases) {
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
            done.map((e) => [e['id'], e['xp']]),
            [['M01', 60]]
        );
        assert.equal(m.dirty, true, 'bridge must save now (progress never lost)');
        assert.equal(m.save.profile.xp, 60 + 50, 'mission + A01 committed before run end');
        assert.equal(feed(m, [trick(4, 40), trick(5, 50)]).filter((e) => e.kind === 'missionComplete').length, 0);
        assert.equal(required(m.save.missions.active[0], 'active[0]').id, 'M01', 'no mid-run redraw');
        assert.equal(P.swapMission(m, 1).ok, false, 'no swap mid-run');
        const report = end(m);
        assert.deepEqual(report.completedMissions, ['M01']);
        assert.equal(report.xp['missions'], 60);
        assert.equal(report.newMissions.length, 1);
        assert.notEqual(required(m.save.missions.active[0], 'active[0]').id, 'M01');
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
        assert.equal(required(P.missionCards(m)[0], 'missionCards[0]').progress, 0);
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
        const first = required(a.save.missions.active[0], 'active[0]').id;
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
        assert.ok(required(P.missionCards(m)[0], 'missionCards[0]').hint);
        start(m);
        feed(m, [trick(1, 10)]);
        end(m);
        assert.equal(required(P.missionCards(m)[1], 'missionCards[1]').hint, null);
        assert.equal(required(m.save.missions.active[1], 'active[1]').idleRuns, 0);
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
        assert.equal(required(P.missionCards(m)[0], 'missionCards[0]').progress, 3);
        start(m, 'libre', RUINS);
        const done = feed(m, [bank(1, 50, 3)]).filter((e) => e.kind === 'missionComplete');
        assert.deepEqual(
            done.map((e) => [e['id'], e['xp'], e['reward']]),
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
            assert.equal(card.xp, Math.round(required(Catalog.MISSION_XP[card.tier], `MISSION_XP[${card.tier}]`) / 2));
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
        assert.equal(
            required(P.missionCards(m)[0], 'missionCards[0]').progress,
            0,
            'the landing right after the grind must be clean'
        );
        const done = feed(m, [grindEnd(10), landing(11, 'clean')]).filter((e) => e.kind === 'missionComplete');
        assert.equal(done[0]?.['id'], 'M25');
        end(m);
        assert.ok(m.save.cosmetics.owned.includes('O3'));
    });
});

void describe('Cumulative missions', () => {
    void test('a stored cumulative goal state gets defined transient fields, so streak goals never produce NaN', () => {
        const m = model();
        forceMissions(m, ['M15']);
        const run = P.beginRun(m, { mode: 'voyage' });
        const running = required(run.missions[0], 'missions[0]');
        assert.equal(running.st.streak, 0);
        assert.equal(running.st.cursor, 0);
        const goal: Goal = { on: 'act:end', eval: 'streak', target: 3 };
        assert.equal(P.stepGoal(goal, running.st, 'act:end', {}), true);
        assert.equal(running.st.progress, 1);
        assert.ok(Number.isFinite(running.st.progress));
    });
});
