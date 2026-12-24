// The three missions under way: how they are drawn, changed, and completed.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import * as Catalog from '../../../Scripts/journey/meta/catalog.ts';
import { beginRun, progressView, swapMission } from '../../../Scripts/journey/meta/progression.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { happened } from '../support/events.ts';
import {
    CANYON,
    DUNES,
    OASIS,
    RUINS,
    earned,
    end,
    giveMissions,
    newPlayer,
    nextVisit,
    playerAt,
    ride,
    tell,
} from './helpers.ts';
import type { Model } from '../../../Scripts/journey/meta/progression/model.ts';

const { MISSIONS, missionById } = Catalog;

const active = ({ save }: Model) => save.missions.active.map(({ id }) => id);
const card = ({ save }: Model, index: number) => required(progressView(save).missions[index], 'card');
const SEEDS = Array.from({ length: 60 }, (_, index) => index + 1);

void describe('Draw of the missions', () => {
    void test('three easy ones for a new player, always the same for one seed', () => {
        const drawn = active(playerAt(1, { seed: 42 }));
        assert.equal(new Set(drawn).size, 3);
        assert.ok(drawn.every((id) => missionById(id).tier === 1));
        assert.deepEqual(active(playerAt(1, { seed: 42 })), drawn);
        assert.ok(new Set(SEEDS.map((seed) => active(playerAt(1, { seed })).join())).size > 20);
    });

    void test('never harder than the level allows, and one of them as hard as it allows', () => {
        for (const [level, highest] of [
            [3, 2],
            [7, 3],
            [12, 4],
        ] as const) {
            for (const seed of SEEDS) {
                const tiers = active(playerAt(level, { seed })).map((id) => missionById(id).tier);
                assert.equal(Math.max(...tiers), highest, `level ${level}, seed ${seed}: ${tiers.join()}`);
            }
        }
    });

    void test('one landscape, one gesture to learn and one long mission at most', () => {
        for (const seed of SEEDS) {
            const drawn = active(playerAt(12, { seed, everywhere: true })).map(missionById);
            assert.equal(drawn.length, 3);
            assert.ok(drawn.filter(({ biome }) => biome).length <= 1, `seed ${seed}`);
            assert.ok(drawn.filter(({ mechanic }) => mechanic).length <= 1, `seed ${seed}`);
            assert.ok(drawn.filter(({ scope }) => scope === 'cumul').length <= 1, `seed ${seed}`);
        }
    });

    void test('none in a landscape that is still closed', () => {
        for (const seed of SEEDS)
            for (const { biome } of active(playerAt(12, { seed })).map(missionById))
                assert.ok(biome === undefined || biome === DUNES);
    });

    void test('the player can change one: it comes back once the others have been drawn', () => {
        const model = playerAt(1, { seed: 7 });
        const [first = '', ...others] = active(model);
        const seen = [first];
        do {
            swapMission(model.save, seen.at(-1) ?? '');
            assert.deepEqual(active(model).slice(1), others);
            seen.push(required(active(model)[0], 'first mission'));
        } while (seen.at(-1) !== first);
        const easy = MISSIONS.filter(({ tier }) => tier === 1).length;
        assert.equal(new Set(seen).size, easy - others.length);
        swapMission(model.save, 'M99');
        assert.deepEqual(active(model), [first, ...others]);
    });

    void test('once they are all done, the harder ones come back for half of the experience, without their gift', () => {
        const model = playerAt(12, { everywhere: true });
        model.save.missions.done = MISSIONS.map(({ id }) => id);
        giveMissions(model);
        const { missions } = progressView(nextVisit(model).save);
        assert.equal(missions.length, 3);
        for (const { id, echo, xp, rewardName } of missions) {
            const { tier } = missionById(id);
            assert.ok(tier > 1);
            assert.deepEqual([echo, xp, rewardName], [true, Catalog.MISSION_XP[tier] / 2, null]);
        }
    });
});

void describe('Missions during a run', () => {
    void test('one that is completed gives its experience at once, and its place after the run', () => {
        const model = newPlayer();
        giveMissions(model, 'M01', 'M02', 'M03');
        beginRun(model, 'libre', DUNES);
        const effects = tell(model, ...[1, 2, 3].map((t) => happened('trick', { t })));
        const name = 'Réussir 3 figures propres';
        assert.deepEqual(earned(effects, 'mission'), [{ kind: 'mission', name, xp: 60, echo: false }]);
        assert.equal(model.save.profile.xp, 60 + 50, 'with the achievement of the first flip');
        assert.deepEqual(earned(tell(model, happened('trick'), happened('trick')), 'mission'), []);
        assert.deepEqual(active(model), ['M01', 'M02', 'M03']);
        const report = required(end(model), 'report');
        assert.deepEqual([report.missions, report.xp.missions], [[name], 60]);
        assert.deepEqual(active(model).slice(1), ['M02', 'M03']);
        assert.notEqual(active(model)[0], 'M01');
        assert.deepEqual(model.save.missions.done, ['M01']);
    });

    void test('one that asks for a best takes the best, not the sum', () => {
        const model = newPlayer();
        giveMissions(model, 'M07');
        const distance = (meters: number) => ride(model, { events: [happened('distance', { meters })] }).missions;
        assert.deepEqual([distance(600), distance(900), distance(1000).length], [[], [], 1]);
    });

    void test('one that adds seconds up waits for its total', () => {
        const model = playerAt(3);
        giveMissions(model, 'M17');
        beginRun(model, 'libre', DUNES);
        assert.deepEqual(earned(tell(model, happened('glide:end', { seconds: 6 })), 'mission'), []);
        assert.equal(earned(tell(model, happened('glide:end', { seconds: 4 })), 'mission').length, 1);
    });

    void test('one that wants different things counts each once', () => {
        const model = playerAt(3);
        giveMissions(model, 'M16');
        beginRun(model, 'libre', DUNES);
        const slide = (railId: number) => earned(tell(model, happened('grind:start', { railId })), 'mission').length;
        assert.deepEqual([1, 1, 2, 2, 3].map(slide), [0, 0, 0, 0, 1]);
    });

    void test('one of a landscape only moves there, and is not idle elsewhere', () => {
        const model = playerAt(3, { everywhere: true });
        giveMissions(model, 'M13', 'M01', 'M02');
        const events = Array.from({ length: 10 }, (_, t) => happened('pickup', { kind: 'low', t }));
        assert.deepEqual(ride(model, { events }).missions, []);
        assert.deepEqual(
            model.save.missions.active.map(({ idleRuns }) => idleRuns),
            [0, 1, 1]
        );
        assert.equal(ride(model, { levelId: OASIS, events }).missions.length, 1);
    });

    void test('one of a mode only moves in it', () => {
        const events = [happened('distance', { t: 200 })];
        const model = newPlayer();
        giveMissions(model, 'M32');
        assert.deepEqual(ride(model, { mode: 'voyage', events }).missions, []);
        assert.equal(ride(model, { events }).missions.length, 1);
    });

    void test('its hint comes after three runs without any progress', () => {
        const model = newPlayer();
        giveMissions(model, 'M09', 'M01');
        for (let run = 0; run < 2; run++) ride(model);
        assert.deepEqual([card(model, 0).hint, card(model, 1).hint], [null, null]);
        ride(model);
        assert.deepEqual(
            [card(model, 0).hint, card(model, 1).hint],
            [missionById('M09').hint, missionById('M01').hint]
        );
        ride(model, { events: [happened('trick')] });
        assert.deepEqual([card(model, 0).hint, card(model, 1).hint], [missionById('M09').hint, null]);
    });

    void test('a long one goes on from run to run, and from visit to visit', () => {
        const events = [happened('combo:bank', { multiplier: 3 })];
        let model = playerAt(12, { everywhere: true });
        giveMissions(model, 'M30', 'M01', 'M02');
        for (const levelId of [DUNES, CANYON, CANYON, OASIS]) {
            ride(model, { levelId, events });
            model = nextVisit(model);
        }
        assert.deepEqual(card(model, 0), {
            id: 'M30',
            scopeLabel: 'AU FIL DES VOYAGES',
            text: 'Encaisser ×3 dans chaque horizon',
            biomeName: null,
            progress: 3,
            target: 4,
            echo: false,
            xp: 250,
            rewardName: 'Poussière d’étoiles',
            hint: null,
        });
        beginRun(model, 'libre', RUINS);
        const names = tell(model, ...events).flatMap((effect) => ('name' in effect ? [effect.name] : []));
        assert.ok(names.includes('Encaisser ×3 dans chaque horizon'));
        assert.ok(names.includes('Poussière d’étoiles'), 'its gift comes at once');
    });

    void test('gestures in a row start again when the one waited for is done wrong', () => {
        const model = playerAt(7);
        giveMissions(model, 'M25');
        const slide = (t: number) => happened('grind:end', { t });
        beginRun(model, 'libre', DUNES);
        const failed = tell(
            model,
            slide(1),
            happened('landing', { kind: 'ordinary', t: 2 }),
            happened('landing', { t: 3 }),
            slide(10),
            happened('landing', { t: 15 })
        );
        assert.deepEqual(earned(failed, 'mission'), []);
        assert.equal(earned(tell(model, slide(20), happened('landing', { t: 21 })), 'mission').length, 1);
        assert.ok(model.save.cosmetics.owned.includes('O3'));
    });

    void test('a double turn has two seconds after the wing is folded', () => {
        const model = playerAt(12);
        giveMissions(model, 'M29');
        const fold = (t: number) => happened('glide:end', { t });
        const flip = (t: number, turns: number) => happened('trick', { t, turns });
        beginRun(model, 'libre', DUNES);
        const failed = tell(model, fold(10), flip(11, 1), fold(20), flip(23, 2));
        assert.deepEqual(earned(failed, 'mission'), []);
        assert.equal(earned(tell(model, fold(30), flip(31.1, 2)), 'mission').length, 1);
    });
});
