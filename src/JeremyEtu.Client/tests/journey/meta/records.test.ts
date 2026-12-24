// What a run of Libre leaves: the records and the medals of its landscape, and the logbook.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MEDALS, medalForScore } from '../../../Scripts/journey/meta/catalog.ts';
import { beginRun, collectionView, progressView } from '../../../Scripts/journey/meta/progression.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { happened } from '../support/events.ts';
import { allDone } from './challenge-helpers.ts';
import { CANYON, DUNES, OASIS, end, newPlayer, ride } from './helpers.ts';
import type { Model } from '../../../Scripts/journey/meta/progression/model.ts';

const recordOf = ({ save }: Model, levelId = DUNES) =>
    required(
        progressView(save).biomes.find((biome) => biome.levelId === levelId),
        levelId
    ).record;

const FIRST = {
    distance: 1500,
    score: 6000,
    seconds: 190,
    seed: 42,
    bestCombo: 3,
    bestTrick: { name: 'Salto', points: 500 },
};

void describe('Records of Libre', () => {
    void test('the first run sets them, and beats nothing', () => {
        const model = newPlayer();
        assert.equal(recordOf(model), null);
        const { libre, xp } = ride(model, FIRST);
        assert.deepEqual([libre?.seed, libre?.previous, xp.records, xp.medals], [42, null, 0, 30]);
        assert.deepEqual(recordOf(model), {
            score: 6000,
            distance: 1500,
            seconds: 190,
            combo: 3,
            trick: { name: 'Salto', points: 500 },
            medal: { tier: 1, name: 'Bronze' },
            seed: 42,
            ghost: false,
        });
    });

    void test('each best is kept on its own, and the terrain is the one of the best score', () => {
        const model = newPlayer();
        ride(model, FIRST);
        const first = recordOf(model);
        const trick = { name: 'Double salto', points: 1300 };
        const better = ride(model, { distance: 1400, score: 9000, seconds: 240, seed: 43, bestTrick: trick });
        assert.deepEqual([better.libre?.previous, better.xp.records, better.xp.medals], [first, 20, 50]);
        const best = {
            score: 9000,
            distance: 1500,
            seconds: 240,
            combo: 3,
            trick,
            medal: { tier: 2, name: 'Argent' },
            seed: 43,
            ghost: false,
        };
        assert.deepEqual(recordOf(model), best);
        const worse = ride(model, { distance: 300, score: 2300, seconds: 30, seed: 44 });
        assert.deepEqual([worse.xp.records, worse.xp.medals], [0, 0]);
        assert.deepEqual(recordOf(model), best);
        assert.equal(recordOf(model, CANYON), null);
    });

    void test('neither the Voyage nor Zen has any', () => {
        const model = newPlayer();
        assert.equal(ride(model, { mode: 'voyage', ...FIRST }).libre, null);
        beginRun(model, 'zen', DUNES);
        end(model, FIRST);
        assert.equal(recordOf(model), null);
    });
});

void describe('Medals', () => {
    void test('2 000, 8 000, 50 000 and 180 000 points', () => {
        assert.deepEqual(
            [0, 1999, 2000, 7999, 8000, 50_000, 179_999, 3e6].map(medalForScore),
            [0, 0, 1, 1, 2, 3, 3, 4]
        );
    });

    void test('each gives its experience once in a landscape', () => {
        const model = newPlayer();
        const xpUpTo = (tier: number) => MEDALS.slice(0, tier).reduce((sum, medal) => sum + medal.xp, 0);
        const best = ride(model, { score: 400_000 });
        assert.equal(best.xp.medals, xpUpTo(4));
        assert.ok(best.achievements.includes('Tempête apprivoisée'));
        assert.ok(best.cosmetics.includes('Or du couchant') && best.cosmetics.includes('Tempêtière'));
        assert.equal(ride(model, { score: 900_000 }).xp.medals, 0);
        assert.equal(ride(model, { score: 60_000, levelId: CANYON }).xp.medals, xpUpTo(3));
    });

    void test('silver in three landscapes gives a board', () => {
        const model = newPlayer();
        const boards = [DUNES, CANYON, OASIS].map((levelId) =>
            ride(model, { levelId, score: 8000 }).cosmetics.includes('Argent des crêtes')
        );
        assert.deepEqual(boards, [false, false, true]);
    });
});

void describe('Logbook', () => {
    void test('adds the runs up', () => {
        const model = newPlayer();
        ride(model, {
            events: [
                happened('trick', { direction: 'back', turns: 2 }),
                happened('trick', { kind: 'grab', turns: 0, direction: null }),
                happened('gap:clear', { close: true }),
                happened('obstacle:clear'),
                happened('flow:start'),
                happened('flow:end', { seconds: 8.5 }),
            ],
            distance: 800,
            score: 2500,
            seconds: 120,
            perfects: 4,
            challenges: allDone('C01', 'C16', 'C30'),
        });
        ride(model, { score: 400, seconds: 30, perfects: 1 });
        const { lifetime, records } = collectionView(model.save);
        assert.deepEqual(lifetime, {
            libreRuns: 2,
            bestScore: 2500,
            longestStorm: 120,
            stormSeconds: 150,
            tricks: 2,
            backFlips: 1,
            maxTurns: 2,
            flows: 1,
            flowSeconds: 8.5,
            chasms: 1,
            hazards: 1,
            closeCalls: 1,
            perfects: 5,
            challenges: 3,
            challengeSets: 1,
        });
        assert.deepEqual(
            records.map(({ name, record }) => [name, record.score]),
            [['L’aube des dunes', 2500]]
        );
    });
});
