// The Voyage, and what it opens: landscapes, cosmetics, the next chapter.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CHAPTERS, COSMETICS, MEMORY_XP } from '../../../Scripts/journey/meta/catalog.ts';
import { beginRun, createModel, equip, progressView } from '../../../Scripts/journey/meta/progression.ts';
import { chapterOf, createSave, recordOf } from '../../../Scripts/journey/meta/save.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { happened } from '../support/events.ts';
import {
    CANYON,
    DUNES,
    FINALE,
    OASIS,
    RUINS,
    earned,
    end,
    giveMissions,
    newPlayer,
    playerAt,
    ride,
    tell,
} from './helpers.ts';
import type { Model } from '../../../Scripts/journey/meta/progression/model.ts';

const memory = (chapterId: string, index: number, t = 0) =>
    happened('memory:found', { chapterId, index, memoryId: `${chapterId}-${index}`, t });
const arrival = (chapterId: string, t: number, x = 0) => happened('chapter:end', { chapterId, t, x });
const chapters = ({ save }: Model) => progressView(save).chapters;

void describe('Landscapes', () => {
    void test('the next one opens after 1200 m in one run of Libre, and stays open', () => {
        const model = newPlayer();
        assert.deepEqual(ride(model, { distance: 1199 }).biomes, []);
        assert.deepEqual(ride(model, { distance: 1250 }).biomes, ['Les falaises roses']);
        assert.deepEqual(ride(model, { distance: 5000 }).biomes, []);
        beginRun(model, 'zen', CANYON);
        end(model, { distance: 5000 });
        assert.deepEqual(model.save.unlocks.biomes, [DUNES, CANYON], 'Zen opens none');
    });

    void test('they were all open once: one already ridden stays so, with those before it', () => {
        const save = createSave(1);
        recordOf(save, OASIS).distance = 90;
        createModel(save);
        assert.deepEqual(save.unlocks.biomes, [DUNES, CANYON, OASIS]);
    });
});

void describe('Cosmetics', () => {
    void test('the player wears what they have, and it is no longer new', () => {
        const { save } = playerAt(4);
        assert.deepEqual(save.cosmetics.unseen, ['S2', 'S3', 'B2']);
        equip(save, 'S3');
        equip(save, 'S4');
        assert.deepEqual(save.cosmetics.equipped, { outfit: 'O0', board: 'B0', scarf: 'S3', trail: 'T0' });
        assert.deepEqual(save.cosmetics.unseen, ['S2', 'B2']);
    });
});

void describe('Voyage', () => {
    void test('one descent, from the first chapter to the last', () => {
        const model = newPlayer();
        assert.deepEqual(
            chapters(model).map(({ unlocked }) => unlocked),
            [true, false, false, false, false]
        );
        beginRun(model, 'voyage', DUNES);
        let t = 0,
            x = 0;
        const effects = CHAPTERS.flatMap(({ id, acts, memories }, index) => {
            const found = Array.from({ length: memories }, (_, each) => memory(id, each, t + 5));
            t += 100 + index;
            x += acts * 240;
            return tell(model, ...found, arrival(id, t, x));
        });
        assert.equal(earned(effects, 'memory').length, 15);
        assert.equal(earned(effects, 'chapter').length, 5);
        assert.equal(earned(effects, 'epilogue').length, 1);
        assert.equal(model.run?.leg.levelId, FINALE);

        const report = required(end(model, { distance: x }), 'report');
        const seconds = [100, 101, 102, 103, 104];
        assert.deepEqual(report.voyage, {
            chapters: CHAPTERS.map(({ id }, index) => ({
                id,
                seconds: seconds[index],
                newBest: false,
                memoriesFound: 3,
                memoriesTotal: 3,
            })),
            memories: 15,
        });
        assert.deepEqual([report.xp.chapter, report.xp.memories], [250 * 4 + 400, 15 * MEMORY_XP]);
        assert.deepEqual(report.biomes, [
            'Les falaises roses',
            'Les jardins du ciel',
            'Les arches de lune',
            'L’aube retrouvée',
        ]);
        for (const name of ['Le vent se lève', 'Voyage accompli', 'Mémoire entière'])
            assert.ok(report.achievements.includes(name), name);
        assert.deepEqual(
            chapters(model).map(({ unlocked, completed, bestSeconds }) => ({ unlocked, completed, bestSeconds })),
            seconds.map((bestSeconds) => ({ unlocked: true, completed: true, bestSeconds }))
        );
    });

    void test('what is reached stays, even when the rider stops on the way', () => {
        const model = newPlayer();
        const { voyage } = ride(model, {
            mode: 'voyage',
            events: [arrival('ch1', 80, 1200), memory('ch2', 1, 90)],
        });
        assert.deepEqual([voyage?.chapters.map(({ id }) => id), voyage?.memories], [['ch1'], 1]);
        assert.deepEqual(
            chapters(model).map(({ unlocked, completed, memoriesFound }) => [unlocked, completed, memoriesFound]),
            [
                [true, true, 0],
                [true, false, 1],
                [false, false, 0],
                [false, false, 0],
                [false, false, 0],
            ]
        );
        assert.deepEqual(chapterOf(model.save, 'ch2').memories, [false, true, false]);
    });

    void test('a chapter gives its experience once, and keeps its best time', () => {
        const model = newPlayer();
        const cross = (seconds: number) => {
            const report = ride(model, {
                mode: 'voyage',
                events: [memory('ch1', 0), memory('ch1', 0), arrival('ch1', seconds)],
            });
            return [report.xp.chapter, report.xp.memories, required(report.voyage, 'voyage').chapters[0]?.newBest];
        };
        assert.deepEqual(cross(110), [250, MEMORY_XP, false]);
        assert.deepEqual(cross(120), [0, 0, false]);
        assert.deepEqual(cross(90.04), [0, 0, true]);
        assert.equal(chapterOf(model.save, 'ch1').bestSeconds, 90);
    });

    void test('the epilogue needs the end and every memory, in any order', () => {
        const model = newPlayer();
        const { save } = model;
        for (const id of ['ch1', 'ch2', 'ch3', 'ch4']) chapterOf(save, id).memories.fill(true);
        beginRun(model, 'voyage', FINALE);
        assert.deepEqual(earned(tell(model, arrival('ch5', 60)), 'epilogue'), []);
        end(model);
        beginRun(model, 'voyage', FINALE);
        const found = tell(model, memory('ch5', 0), memory('ch5', 1), memory('ch5', 2), arrival('ch5', 60));
        assert.equal(earned(found, 'epilogue').length, 1);
    });

    void test('a mission of a landscape is measured from its entrance', () => {
        const model = playerAt(7);
        giveMissions(model, 'M14');
        beginRun(model, 'voyage', OASIS);
        const clean = (x: number) => earned(tell(model, happened('distance', { x })), 'mission').length;
        tell(model, arrival('ch3', 100, 1440));
        assert.equal(model.run?.leg.levelId, RUINS);
        assert.deepEqual([clean(1500), clean(2900), clean(2940)], [0, 0, 1]);
    });

    void test('each chapter gives its cosmetics', () => {
        for (const { id, levelId } of CHAPTERS) {
            const gifts = COSMETICS.filter(({ feat }) => feat?.kind === 'chapter' && feat.id === id);
            assert.ok(gifts.length > 0, id);
            const { cosmetics } = ride(newPlayer(), { mode: 'voyage', levelId, events: [arrival(id, 60)] });
            for (const { name } of gifts) assert.ok(cosmetics.includes(name), name);
        }
    });
});
