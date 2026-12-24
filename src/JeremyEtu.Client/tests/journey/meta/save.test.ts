import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
    BACKUP_KEY,
    SAVE_KEY,
    SAVE_VERSION,
    bestDistanceKey,
    browserStorage,
    chapterOf,
    createSave,
    loadSave,
    recordOf,
    writeSave,
    type Save,
} from '../../../Scripts/journey/meta/save.ts';
import { happened } from '../support/events.ts';
import { memoryStorage } from '../support/memory-storage.ts';
import { CANYON, DUNES, RUINS, playerAt, ride } from './helpers.ts';

const kept = (save: object) => memoryStorage({ [SAVE_KEY]: JSON.stringify({ v: SAVE_VERSION, ...save }) });
/** The order of what the player has does not matter. */
const unordered = (save: Save): unknown =>
    JSON.parse(JSON.stringify(save), (_, value: unknown) =>
        Array.isArray(value) && typeof value[0] === 'string' ? value.map(String).toSorted() : value
    );
const read = (save: object) => loadSave(kept(save), 7).save;

void describe('Save', () => {
    void test('a first visit reads nothing, and writes nothing', () => {
        const storage = memoryStorage();
        const { save, firstVisit } = loadSave(storage, 7);
        assert.deepEqual([firstVisit, storage.writes], [true, 0]);
        assert.deepEqual([save.v, save.seed, save.profile.xp], [SAVE_VERSION, 7, 0]);
        assert.deepEqual(save.unlocks.biomes, [DUNES]);
        assert.deepEqual(save.cosmetics, {
            owned: ['S0', 'B0', 'T0', 'O0'],
            equipped: { outfit: 'O0', board: 'B0', scarf: 'S0', trail: 'T0' },
            unseen: [],
        });
    });

    void test('what was written is read back as it was', () => {
        const model = playerAt(8, { everywhere: true });
        ride(model, {
            events: [happened('trick', { direction: 'back' }), happened('flow:end', { seconds: 8.5 })],
            distance: 1500,
            score: 9000,
            seconds: 93.4,
            bestTrick: { name: 'Salto arrière', points: 300 },
        });
        ride(model, { mode: 'voyage', events: [happened('memory:found'), happened('chapter:end', { t: 71.3 })] });
        const storage = memoryStorage();
        const text = JSON.stringify(model.save);
        writeSave(storage, text);
        assert.ok(text.length < 8000, `${text.length} characters`);
        const file = loadSave(storage, 7);
        assert.deepEqual([file.firstVisit, file.storage], [false, storage]);
        assert.deepEqual(unordered(file.save), unordered(model.save));
    });

    void test('what cannot be read is put aside, and the player starts again', () => {
        for (const text of ['{"v":1,"profile":', '[1,2,3]', '{"profile":{"xp":10}}', 'null', '12']) {
            const storage = memoryStorage({ [SAVE_KEY]: text });
            const { save, firstVisit } = loadSave(storage, 7);
            assert.deepEqual(save, createSave(7), text);
            assert.equal(firstVisit, false);
            assert.deepEqual([storage.getItem(BACKUP_KEY), storage.getItem(SAVE_KEY)], [text, text]);
        }
    });

    void test('a save from a newer version is read, and never replaced', () => {
        const text = JSON.stringify({ v: SAVE_VERSION + 1, profile: { xp: 5000, name: 'Ysé' }, more: { a: 1 } });
        const storage = memoryStorage({ [SAVE_KEY]: text });
        const file = loadSave(storage, 7);
        assert.deepEqual([file.save.profile.xp, file.storage], [5000, null]);
        writeSave(storage, JSON.stringify(createSave(7)));
        assert.equal(storage.getItem(SAVE_KEY), text, 'another tab may have written it since');
    });

    void test('without a storage, or without room in it, the game goes on', (t) => {
        assert.deepEqual(loadSave(null, 7), { save: createSave(7), storage: null, firstVisit: false });
        writeSave(null, '{}');
        const full = {
            getItem: () => null,
            setItem() {
                throw new Error('QuotaExceededError');
            },
        };
        writeSave(full, '{}');
        t.mock.getter(globalThis, 'localStorage', () => {
            throw new Error('SecurityError');
        });
        assert.equal(browserStorage(), null);
    });

    void test('each field is read on its own: a wrong one takes its first value', () => {
        const save = read({
            seed: -3,
            profile: { xp: 450.9 },
            unlocks: { biomes: ['nowhere', CANYON, CANYON] },
            story: { chapters: { ch1: { done: 'yes', memories: [true, 'x', true, true], bestSeconds: 12.5 } } },
            records: {
                nowhere: { score: 1 },
                [CANYON]: 'nope',
                [DUNES]: {
                    score: -5,
                    distance: 1e12,
                    seconds: 12.34,
                    combo: 4.9,
                    trick: { name: 'Triple salto', points: 1900.7 },
                    medal: 7,
                    seed: 5,
                    ghost: true,
                },
            },
            lifetime: { tricks: 12.9, flowSeconds: 3.5, chasms: -1, flows: '4', more: 3 },
            missions: {
                active: [
                    { id: 'M99' },
                    { id: 'M01', idleRuns: -2 },
                    { id: 'M01' },
                    { id: 'M02', idleRuns: 2, done: true, echo: true },
                    { id: 'M03' },
                    { id: 'M04' },
                ],
                done: ['M05', 'nope'],
                backOfQueue: ['M07', 'nope', 'M06', 'M07'],
                cumul: { M30: { progress: 2, set: [DUNES, { more: 1 }] }, M01: { progress: 1 } },
            },
            achievements: ['A02', 'Z99', 'A01'],
            cosmetics: {
                owned: ['S4', 'ZZ'],
                equipped: { scarf: 'S9', board: 'S4', trail: 'T0' },
                unseen: ['S9', 'S4'],
            },
            stats: { runs: 'many', zenSeconds: 600.5, trickKinds: ['moonwalk', 'grab'] },
        });
        assert.deepEqual([save.seed, save.profile.xp], [7, 450]);
        assert.deepEqual(save.unlocks.biomes, [DUNES, CANYON]);
        assert.deepEqual(chapterOf(save, 'ch1'), { done: false, memories: [true, false, true], bestSeconds: 12.5 });
        assert.deepEqual(recordOf(save, DUNES), {
            score: 0,
            distance: 1e9,
            seconds: 12.34,
            combo: 4,
            trick: { name: 'Triple salto', points: 1900 },
            medal: 4,
            seed: 5,
            ghost: true,
            mastered: false,
        });
        assert.deepEqual(recordOf(save, CANYON), recordOf(createSave(1), CANYON));
        const { tricks, flowSeconds, chasms, flows } = save.lifetime;
        assert.deepEqual([tricks, flowSeconds, chasms, flows, 'more' in save.lifetime], [12, 3.5, 0, 0, false]);
        assert.deepEqual(save.missions, {
            active: [
                { id: 'M01', idleRuns: 0, done: false, echo: false },
                { id: 'M02', idleRuns: 2, done: true, echo: true },
                { id: 'M03', idleRuns: 0, done: false, echo: false },
            ],
            done: ['M05'],
            draws: 0,
            backOfQueue: ['M07', 'M06'],
            cumul: { M30: { progress: 2, set: [DUNES] } },
        });
        assert.deepEqual(save.achievements, ['A01', 'A02']);
        assert.deepEqual(save.cosmetics, {
            owned: ['S0', 'S4', 'B0', 'T0', 'O0'],
            equipped: { outfit: 'O0', board: 'B0', scarf: 'S0', trail: 'T0' },
            unseen: ['S4'],
        });
        assert.deepEqual(save.stats, { runs: 0, zenSeconds: 600.5, trickKinds: ['grab'] });
    });

    void test('up to version 2, the records of Libre were in two places, and the achievements had their dates', () => {
        const save = read({
            v: 2,
            libre: {
                best: { [DUNES]: 1800, [CANYON]: 400 },
                bestCombo: { [DUNES]: 4 },
                masteryAll: { [CANYON]: true },
            },
            records: { [DUNES]: { distance: 900, combo: 2, score: 700 }, [CANYON]: { distance: 950 } },
            achievements: { A01: 1_727_294_400_000, Z99: 1 },
        });
        const { score, distance, combo } = recordOf(save, DUNES);
        assert.deepEqual([score, distance, combo], [700, 1800, 4]);
        assert.deepEqual([recordOf(save, CANYON).distance, recordOf(save, CANYON).mastered], [950, true]);
        assert.deepEqual([save.v, save.achievements], [SAVE_VERSION, ['A01']]);
    });

    void test('the best distance of a run cut short is taken back', () => {
        const storage = memoryStorage({
            [bestDistanceKey(DUNES)]: '1834',
            [bestDistanceKey(CANYON)]: 'garbage',
            [bestDistanceKey(RUINS)]: '-4',
        });
        const { save, firstVisit } = loadSave(storage, 7);
        assert.equal(firstVisit, false);
        assert.deepEqual(
            [DUNES, CANYON, RUINS].map((id) => recordOf(save, id).distance),
            [1834, 0, 0]
        );
    });
});
