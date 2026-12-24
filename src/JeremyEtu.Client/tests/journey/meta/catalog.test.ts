// The data of the progression: what the types cannot say.
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { describe, test } from 'node:test';
import * as Catalog from '../../../Scripts/journey/meta/catalog.ts';
import { levelFolder } from '../support/level-files.ts';
import { CANYON, DUNES, OASIS, RUINS } from './helpers.ts';

const { ACHIEVEMENTS, BIOMES, CHAPTERS, COSMETICS, MISSIONS } = Catalog;

const assertUnique = (ids: readonly string[]) => assert.equal(new Set(ids).size, ids.length);

void describe('Catalogue', () => {
    void test('the landscapes are those of the server, in the order of the Voyage', async () => {
        const files = (await readdir(levelFolder)).filter((name) => name.endsWith('.json'));
        assert.deepEqual(BIOMES.map(({ levelId }) => `${levelId}.json`).sort(), files.sort());
        assert.deepEqual(
            CHAPTERS.map(({ levelId }) => levelId),
            BIOMES.map(({ levelId }) => levelId)
        );
        assert.deepEqual(Catalog.ORIGINAL_LEVEL_IDS, [DUNES, CANYON, OASIS, RUINS]);
    });

    void test('41 missions of four tiers, 29 achievements, 5 chapters and 15 memories', () => {
        assertUnique(MISSIONS.map(({ id }) => id));
        assert.deepEqual(
            [1, 2, 3, 4].map((tier) => MISSIONS.filter((mission) => mission.tier === tier).length),
            [9, 15, 12, 5]
        );
        assertUnique(ACHIEVEMENTS.map(({ id }) => id));
        assert.equal(ACHIEVEMENTS.length, 29);
        assertUnique(CHAPTERS.map(({ id }) => id));
        assert.equal(CHAPTERS.length, 5);
        assert.equal(Catalog.MEMORY_TOTAL, 15);
        for (const { goal, id } of MISSIONS) assert.ok(goal.target > 0, id);
        assert.throws(() => Object.assign(MISSIONS[0]?.goal ?? {}, { target: 1 }), TypeError);
    });

    void test('a mission and the cosmetic that it gives name each other', () => {
        assertUnique(COSMETICS.map(({ id }) => id));
        const rewards = MISSIONS.flatMap(({ id, reward }) => (reward === undefined ? [] : [[id, reward]]));
        const sources = COSMETICS.flatMap(({ id, feat }) => (feat?.kind === 'mission' ? [[feat.id, id]] : []));
        assert.deepEqual(new Set(rewards.map(String)), new Set(sources.map(String)));
    });

    void test('a new player wears a cosmetic of each kind, there from the start', () => {
        for (const slot of Catalog.COSMETIC_SLOTS) {
            const { feat, slot: its } = Catalog.cosmeticById(Catalog.DEFAULT_EQUIPPED[slot]);
            assert.deepEqual([feat, its], [null, slot]);
        }
    });

    void test('what a feat names exists', () => {
        for (const feat of [
            ...COSMETICS.map((cosmetic) => cosmetic.feat),
            ...ACHIEVEMENTS.map((achievement) => ('feat' in achievement ? achievement.feat : null)),
        ]) {
            if (feat?.kind === 'achievement') Catalog.achievementById(feat.id);
            if (feat?.kind === 'chapter') Catalog.chapterById(feat.id);
        }
        assert.throws(() => Catalog.achievementById('A99'), /A99/);
    });

    void test('past the last level, every five stars give something', () => {
        assert.deepEqual(
            Catalog.STAR_REWARDS.map(({ stars }) => stars),
            [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]
        );
        assert.deepEqual(
            Catalog.STAR_REWARDS.map(({ isTitle }) => isTitle),
            [false, true, false, true, false, true, false, true, false, true]
        );
    });

    void test('texts are short, and name the two lines as the game does', () => {
        for (const { id, text, hint } of MISSIONS) {
            assert.ok(text.length <= 60, `${id}: ${text.length}`);
            assert.ok(hint.length <= 110, `${id}: ${hint.length}`);
            assert.doesNotMatch(text + hint, /→|voie (haute|basse)|rebord/, id);
        }
        for (const { id, text } of ACHIEVEMENTS) {
            assert.doesNotMatch(text, /→|voie (haute|basse)/, id);
            assert.ok(text.endsWith('.'), id);
        }
    });
});
