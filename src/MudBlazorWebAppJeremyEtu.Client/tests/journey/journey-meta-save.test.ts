// H2-008 — pure meta foundation: save load, migrations, sanitize and storage failures.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import {
    BACKUP_KEY,
    LEGACY_BEST_PREFIX,
    SAVE_KEY,
    SAVE_VERSION,
    createDefaultSave,
    createMemoryStorage,
    migrateSave,
    readLegacyBests,
    sanitizeSave,
    writeSave,
} from '../../Scripts/journey/meta/Save.ts';
import type { UnknownRecord } from '../../Scripts/journey/meta/Save.ts';
import { CANYON, DUNES, OASIS, RUINS, end, load, model, now, start } from './journey-meta-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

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
            2: (s) => ({ ...s, v: 3, moved: s['added'] }),
        };
        const { save, steps } = migrateSave({ v: 1, profile: {} }, migrations, 3);
        assert.equal(steps, 2);
        assert.deepEqual([save['v'], save['moved']], [3, true]);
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
        assert.equal(required(save.missions.active[0], 'active[0]').idleRuns, 0);
        assert.deepEqual(save.missions.done, ['M05']);
        assert.deepEqual(Object.keys(save.missions.cumul), ['M30']);
        assert.deepEqual(required(save.missions.cumul['M30'], 'cumul.M30').set, [DUNES]);
        assert.deepEqual(save.achievements, { A01: 0 });
        assert.deepEqual(save.cosmetics.owned, ['S0', 'B0', 'T0', 'O0', 'S4']);
        assert.deepEqual(save.cosmetics.equipped, { outfit: 'O0', board: 'B0', scarf: 'S0', trail: 'T0' });
        assert.deepEqual(save.cosmetics.unseen, []);
        assert.equal(save.stats.runs, 0);
        assert.equal(save.stats.distance, 0);
        assert.deepEqual(save.stats.trickKinds, ['flip']);
        assert.deepEqual(save.story.chapters['ch1'], {
            done: true,
            memories: [true, false, true],
            runs: 0,
            bestSeconds: 0,
        });
        assert.deepEqual(save.story.claimed, ['ch1']);
        assert.equal(Object.keys(save.story.chapters).length, 5);
    });
});

void test('an inherited property name is not mistaken for a level record', () => {
    const save = sanitizeSave({
        v: 2,
        libre: { best: { constructor: 500 }, bestCombo: { constructor: 3 } },
        records: {},
    });
    const record = Object.getOwnPropertyDescriptor(save.records, 'constructor')?.value;
    assert.ok(record, 'a record is created for the level');
    assert.equal(record.distance, 500);
    assert.equal(record.combo, 3);
});
