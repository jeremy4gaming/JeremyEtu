// Horizons 3.0 Flow V4 — progression: save v2 → v2 migration, Libre records and medals, snapshot,
// and the back-flip mapping and star rewards.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import type { Save } from '../../Scripts/journey/meta/Save.ts';
import {
    CANYON,
    DUNES,
    end,
    feed,
    model,
    now,
    recordOf,
    start,
    trick,
    withRecords,
} from './journey-progression-helpers.ts';
import type { GameEvent } from './journey-progression-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

const Catalog = await import('../../Scripts/journey/meta/Catalog.ts');
const P = await import('../../Scripts/journey/meta/Progression.ts');
const S = await import('../../Scripts/journey/meta/Save.ts');

const { MEDALS } = Catalog;
const medalAt = (tier: number) => required(MEDALS[tier], `MEDALS[${tier}]`);

// ---------------------------------------------------------------- save v2
void describe('Save v2 (records, lifetime) and the v1 migration', () => {
    void test('a v1 save migrates: records seeded from libre.best / bestCombo, everything else kept; written back as v2', () => {
        const v1: Omit<Save, 'records' | 'lifetime'> & Partial<Pick<Save, 'records' | 'lifetime'>> =
            S.createDefaultSave({ now, seed: 99 });
        v1.v = 1;
        delete v1.records;
        delete v1.lifetime;
        v1.profile.xp = 1234;
        v1.libre.best = { [DUNES]: 1800, [CANYON]: 400 };
        v1.libre.bestCombo = { [DUNES]: 4 };
        v1.missions.active = [{ id: 'M01', best: 2, idleRuns: 1, done: false, echo: false }];
        const storage = S.createMemoryStorage({
            [S.SAVE_KEY]: JSON.stringify(v1),
            [`${S.LEGACY_BEST_PREFIX}${CANYON}`]: '950',
        });
        const loaded = S.loadSave(storage, { now });
        assert.equal(loaded.status, 'migrated');
        assert.ok(loaded.save);
        assert.equal(loaded.save.v, 2);
        assert.equal(loaded.save.profile.xp, 1234);
        assert.equal(loaded.save.missions.active[0]?.best, 2);
        assert.deepEqual([recordOf(loaded.save, DUNES).distance, recordOf(loaded.save, DUNES).combo], [1800, 4]);
        assert.equal(recordOf(loaded.save, CANYON).distance, 950, 'a higher legacy key is merged into the record');
        assert.equal(recordOf(loaded.save, DUNES).score, 0);
        assert.deepEqual(
            Object.values(loaded.save.lifetime).filter((v) => v !== 0),
            []
        );
        assert.equal(S.writeSave(storage, loaded.save, { now }).ok, true);
        const again = S.loadSave(storage, { now });
        assert.equal(again.status, 'loaded');
        assert.ok(again.save);
        assert.equal(JSON.parse(storage.getItem(S.SAVE_KEY) as string).v, 2);
        assert.equal(recordOf(again.save, CANYON).distance, 950);
    });

    void test('sanitize clamps records and lifetime; unknown / bad shapes are dropped; a v3 save stays read-only', () => {
        const save = S.sanitizeSave({
            v: 2,
            records: {
                [DUNES]: {
                    score: -5,
                    distance: 1e12,
                    seconds: 12.34,
                    combo: 9,
                    medal: 7,
                    seed: 5,
                    ghost: true,
                    trick: { name: '  Triple salto  ', points: 1900.7, turns: 3 },
                },
                'BAD KEY': { score: 1 },
                [CANYON]: 'nope',
            },
            lifetime: { tricks: 12.9, flowSeconds: 3.14159, bogus: 3, chasms: -1 },
        });
        const record = recordOf(save, DUNES);
        assert.deepEqual(
            [record.score, record.distance, record.seconds, record.combo, record.medal, record.seed, record.ghost],
            [0, S.MAX_DISTANCE, 12.3, 5, 4, 5, true]
        );
        assert.deepEqual(record.trick, { name: 'Triple salto', points: 1900, turns: 3 });
        assert.deepEqual(Object.keys(save.records), [DUNES]);
        assert.deepEqual(
            [save.lifetime['tricks'], save.lifetime['flowSeconds'], save.lifetime['chasms'], 'bogus' in save.lifetime],
            [12, 3.1, 0, false]
        );
        const storage = S.createMemoryStorage({ [S.SAVE_KEY]: JSON.stringify({ v: 3, profile: { xp: 10 } }) });
        const loaded = S.loadSave(storage, { now });
        assert.equal(loaded.status, 'readonly');
        assert.ok(loaded.save);
        assert.equal(S.writeSave(storage, loaded.save, { now, readOnly: loaded.readOnly }).ok, false);
    });
});

// ---------------------------------------------------------------- records + medals
void describe('Libre records and medals', () => {
    void test('first run sets first records; a better run reports « nouveau record » with deltas and 20 XP once; a worse one keeps them', () => {
        const m = model();
        start(m);
        feed(m, [['combo:bank', { points: 900, multiplier: 3, links: 9, tricks: 3, final: false, t: 5, x: 50 }]]);
        const first = withRecords(
            end(m, {
                distance: 1500,
                score: 6000,
                seconds: 190,
                seed: 42,
                bestTrick: { name: 'Salto', points: 500, turns: 1 },
                bestBank: { multiplier: 3, points: 900 },
            })
        );
        assert.equal(first.records.score.first, true);
        assert.equal(first.records.score.isNew, true);
        assert.equal(first.anyRecord, false, 'no « nouveau record » on the very first run');
        assert.equal(first.xp['records'], 0);
        assert.equal(first.recordRun, true);
        assert.deepEqual([first.medal.tier, first.medal.name, first.medal.isNew], [1, 'Bronze', true]);
        assert.deepEqual(first.medal.next, { tier: 2, name: 'Argent', score: 8000, remaining: 2000 });
        assert.equal(first.xp['medals'], medalAt(0).xp);
        start(m);
        const better = withRecords(
            end(m, {
                distance: 1400,
                score: 9000,
                seconds: 240,
                seed: 43,
                bestTrick: { name: 'Double salto', points: 1300, turns: 2 },
            })
        );
        assert.deepEqual(
            [better.records.score.isNew, better.records.score.first, better.records.score.delta],
            [true, false, 3000]
        );
        assert.equal(better.records.distance.isNew, false);
        assert.deepEqual([better.records.seconds.isNew, better.records.seconds.delta], [true, 50]);
        assert.equal(better.records.trick.isNew, true);
        assert.equal(better.anyRecord, true);
        assert.equal(better.xp['records'], Catalog.RECORD_XP);
        assert.deepEqual([better.medal.tier, better.medal.previous, better.xp['medals']], [2, 1, medalAt(1).xp]);
        const record = recordOf(m.save, DUNES);
        assert.deepEqual(
            [
                record.score,
                record.distance,
                record.seconds,
                record.seed,
                record.ghostDistance,
                record.trick?.name,
                record.medal,
                record.runs,
            ],
            [9000, 1500, 240, 43, 1400, 'Double salto', 2, 2]
        );
        start(m);
        const worse = withRecords(end(m, { distance: 300, score: 2300, seconds: 30, seed: 44 }));
        assert.equal(worse.anyRecord, false);
        assert.deepEqual([worse.xp['records'], worse.xp['medals'], worse.medal.tier, worse.medal.best], [0, 0, 1, 2]);
        assert.equal(recordOf(m.save, DUNES).seed, 43, 'the record run keeps its seed');
        assert.equal(m.save.libre.best[DUNES], 1500, 'the legacy distance best is still maintained');
    });

    void test('medal thresholds follow the bot tiers; medal XP is once per tier and level; medals unlock cosmetics and A28', () => {
        assert.deepEqual(
            MEDALS.map((x) => x.score),
            [2000, 8000, 50000, 180000]
        );
        assert.deepEqual(
            [0, 1999, 2000, 7999, 8000, 50000, 179999, 3e6].map(Catalog.medalForScore),
            [0, 0, 1, 1, 2, 3, 3, 4]
        );
        const m = model();
        start(m);
        const horizon = end(m, { distance: 9000, score: 400000, seconds: 700, seed: 7 });
        assert.equal(
            horizon.xp['medals'],
            MEDALS.reduce((sum, x) => sum + x.xp, 0)
        );
        assert.ok(horizon.achievements.includes('A28'));
        assert.ok(horizon.unlocks.includes('T7') && horizon.unlocks.includes('O8'), horizon.unlocks.join());
        start(m);
        assert.equal(end(m, { distance: 9000, score: 900000, seconds: 700, seed: 8 }).xp['medals'], 0, 'never twice');
        start(m, 'libre', CANYON);
        assert.equal(
            end(m, { score: 60000, seed: 9 }).xp['medals'],
            medalAt(0).xp + medalAt(1).xp + medalAt(2).xp,
            'per level'
        );
        for (const mode of ['voyage', 'zen']) {
            const other = model();
            start(other, mode);
            const report = end(other, { distance: 2000, score: 500000, seconds: 300 });
            assert.equal(report.records, null, mode);
            assert.deepEqual(Object.keys(other.save.records), [], mode);
        }
    });

    void test('snapshot carries records per biome, medal thresholds, lifetime and star rewards', () => {
        const m = model();
        start(m);
        feed(m, [
            trick(1, { direction: 'back' }),
            ['gap:clear', { gapId: 3, width: 6, close: true, margin: 0.4, t: 2, x: 30 }],
            ['flow:start', { level: 1, trigger: 'gauge', count: 1, multiplier: 2, t: 3, x: 40 }],
            ['flow:end', { reason: 'timeout', seconds: 8.5, count: 1, t: 11, x: 200 }],
        ]);
        end(m, { distance: 800, score: 2500, seconds: 120, seed: 5, reason: 'storm', perfects: 4 });
        const snap = P.metaSnapshot(m);
        const dunes = snap.biomes.find((b) => b.levelId === DUNES);
        assert.ok(dunes?.record);
        assert.deepEqual(
            [dunes.record.score, dunes.record.medal, dunes.record.medalName, dunes.record.seed],
            [2500, 1, 'Bronze', 5]
        );
        assert.deepEqual(
            snap.medals.map((x) => x.name),
            ['Bronze', 'Argent', 'Or', 'Horizon']
        );
        const life = snap.lifetime;
        assert.deepEqual(
            [
                life['tricks'],
                life['backFlips'],
                life['chasms'],
                life['closeCalls'],
                life['flows'],
                life['flowSeconds'],
                life['stormCatches'],
                life['stormSeconds'],
                life['perfects'],
                life['libreRuns'],
            ],
            [1, 1, 1, 1, 1, 8.5, 1, 120, 4, 1]
        );
        assert.equal(snap.starRewards.length, 10);
        assert.ok(snap.starRewards.every((r) => r.reached === false));
    });
});

// ---------------------------------------------------------------- back flip, stars
void describe('Back flip mapping (reverse) and star rewards', () => {
    void test("trick direction 'back' counts as kind 'reverse': A23, M31, and A19 needs it", () => {
        const m = model();
        m.save.missions.active = [{ id: 'M31', best: 0, idleRuns: 0, done: false, echo: false }];
        start(m);
        const other = (kind: string): GameEvent => [
            'trick',
            { kind, turns: 0, route: 'ground', inPassage: false, points: 100, multiplier: 1, t: 2, x: 20 },
        ];
        feed(m, [trick(1), other('grab'), other('grind'), other('cadence')]);
        const report = end(m, { distance: 100 });
        assert.equal(report.achievements.includes('A19'), false, 'the back flip is part of the repertoire now');
        assert.equal(report.achievements.includes('A23'), false);
        start(m);
        feed(m, [trick(1, { direction: 'back' })]);
        const second = end(m, { distance: 100 });
        assert.ok(second.achievements.includes('A23'), second.achievements.join());
        assert.ok(second.achievements.includes('A19'));
        assert.ok(second.completedMissions.includes('M31'));
        assert.deepEqual([...m.save.stats.trickKinds].sort(), ['cadence', 'flip', 'grab', 'grind', 'reverse']);
        const off = model(null, { reverse: false });
        start(off);
        feed(off, [trick(1, { direction: 'back' })]);
        end(off);
        assert.equal(off.save.stats.trickKinds.includes('reverse'), false);
    });

    void test('past level 20 every 5 stars grants a cosmetic or a title', () => {
        const save = S.createDefaultSave({ now, seed: 3 });
        save.profile.xp = Catalog.xpToReachLevel(20) + 10 * Catalog.STAR_XP + 5;
        const m = model(save);
        assert.equal(m.save.profile.stars, 10);
        assert.ok(m.save.cosmetics.owned.includes('S11'), '5 stars: Voie lactée');
        assert.equal(m.save.cosmetics.owned.includes('B7'), false);
        assert.equal(P.metaSnapshot(m).profile.title, 'Astre errant');
        const rewards = Catalog.starRewards();
        assert.deepEqual(
            rewards.map((r) => r.stars),
            [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]
        );
        assert.ok(
            rewards.every((r) => r.kind !== 'none'),
            'every 5 stars grants something'
        );
        assert.deepEqual(
            rewards.map((r) => r.kind),
            ['cosmetic', 'title', 'cosmetic', 'title', 'cosmetic', 'title', 'cosmetic', 'title', 'cosmetic', 'title']
        );
    });
});
