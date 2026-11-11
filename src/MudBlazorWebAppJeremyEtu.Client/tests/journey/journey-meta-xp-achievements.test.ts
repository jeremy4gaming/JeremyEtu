// H2-008 — pure meta progression: XP curve, XP sources, achievements.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import * as Catalog from '../../Scripts/journey/meta/Catalog.ts';
import * as P from '../../Scripts/journey/meta/Progression.ts';
import { createMemoryStorage, LEGACY_BEST_PREFIX } from '../../Scripts/journey/meta/Save.ts';
import { ALL_OFF, DUNES, bank, end, endOrNull, feed, load, model, now, start, trick } from './journey-meta-helpers.ts';
import type { GameEvent } from './journey-meta-helpers.ts';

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
    // its own bucket, tested in journey-progression-records; raw score itself still gives nothing.
    void test('distance XP 1/25 m, capped at 80 per run; no XP from raw score', () => {
        const m = model();
        start(m);
        const report = end(m, { distance: 10_000, score: 999, seconds: 600 });
        assert.equal(report.xp['distance'], 80);
        assert.equal(report.xp['total'], 80);
        start(m);
        assert.equal(end(m, { distance: 1010 }).xp['distance'], 40);
    });

    void test('best banked combo gives XP once, highest only; mastery XP only in Libre', () => {
        const m = model();
        start(m);
        feed(m, [bank(1, 50, 2), bank(2, 90, 4), bank(3, 120, 3)]);
        const report = end(m, { mastery: 3 });
        assert.equal(report.xp['combo'], 35);
        assert.equal(report.xp['mastery'], 40);
        start(m, 'voyage', DUNES, 'ch1');
        feed(m, [['mastery:complete', { flag: 1, bonus: 250, t: 1, x: 10 }]]);
        assert.equal(end(m, { mastery: 7 }).xp['mastery'], 0);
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
        assert.equal(report.xp['total'], 0);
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
            first.map((e) => e['id']),
            ['A01']
        );
        end(m);
        start(m);
        assert.equal(feed(m, [trick(1, 20)]).filter((e) => e.kind === 'achievement').length, 0);
        end(m);
        assert.equal(m.save.achievements['A01'], now());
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
        assert.equal(m.save.achievements['A06'], undefined, 'fault reset the clean stretch');
        const unlocked = feed(m, [['distance', { meters: 2600, t: 160, x: 2600 }]]).map((e) => e['id']);
        assert.ok(unlocked.includes('A06'));
        feed(m, [['wipeout', { lost: { points: 0, multiplier: 1, links: 0 }, t: 170, x: 2700 }], trick(176, 2780)]);
        assert.equal(m.save.achievements['A11'], undefined, 'too late (> 5 s)');
        feed(m, [['wipeout', { lost: { points: 0, multiplier: 1, links: 0 }, t: 180, x: 2800 }], trick(184, 2850)]);
        assert.ok(m.save.achievements['A11']);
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
        assert.equal(m.save.achievements['A07'], undefined);
        feed(m, [act(6, true), act(7, true), act(8, true), act(9, true)]);
        assert.ok(m.save.achievements['A07']);
    });

    void test('retroactive A09 from legacy bests, A10 mastery in every biome, A20 level 20 grants T6', () => {
        const storage = createMemoryStorage(
            Object.fromEntries(Catalog.ORIGINAL_LEVEL_IDS.map((id) => [LEGACY_BEST_PREFIX + id, '2100']))
        );
        const m = model({}, load(storage, { now }).save);
        assert.ok(m.save.achievements['A09']);
        assert.deepEqual(m.save.unlocks.biomes, Catalog.ORIGINAL_LEVEL_IDS);
        for (const id of Catalog.ORIGINAL_LEVEL_IDS) {
            start(m, 'libre', id);
            end(m, { mastery: 7 });
        }
        assert.ok(m.save.achievements['A10']);
        m.save.profile.xp = 12_340;
        start(m);
        end(m, { distance: 400 });
        assert.equal(m.save.profile.level, 20);
        assert.ok(m.save.achievements['A20']);
        assert.ok(m.save.cosmetics.owned.includes('T6'));
    });

    void test('feature-gated achievements stay dormant until their flag is on', () => {
        const off = model({ features: ALL_OFF });
        start(off);
        feed(off, [
            ['grind:end', { railId: 'r1', surface: 'lintel', length: 50, cadence: true, exit: 'hop', t: 3, x: 90 }],
        ]);
        assert.equal(off.save.achievements['A17'], undefined);
        assert.ok(!P.achievementList(off).some((a) => a.id === 'A17'));
        const on = model({ features: { grind: true } });
        start(on);
        feed(on, [
            ['grind:end', { railId: 'r1', surface: 'lintel', length: 50, cadence: true, exit: 'hop', t: 3, x: 90 }],
        ]);
        assert.ok(on.save.achievements['A17']);
    });

    void test('hidden achievements are masked until unlocked', () => {
        const m = model();
        const silence = P.achievementList(m).find((a) => a.id === 'A16');
        assert.equal(silence?.name, '???');
    });
});
