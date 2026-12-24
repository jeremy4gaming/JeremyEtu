// Experience, levels, and the achievements that give some.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import * as Catalog from '../../../Scripts/journey/meta/catalog.ts';
import type { EventOf } from '../../../Scripts/journey/meta/events.ts';
import { beginRun, collectionView, createModel, progressView } from '../../../Scripts/journey/meta/progression.ts';
import { createSave, recordOf } from '../../../Scripts/journey/meta/save.ts';
import { happened } from '../support/events.ts';
import { allDone } from './challenge-helpers.ts';
import { DUNES, end, newPlayer, playerAt, ride, tell } from './helpers.ts';

void describe('Levels', () => {
    void test('a level costs 200, and 50 more each time, up to level 20', () => {
        const reached = [
            0, 200, 450, 750, 1100, 1500, 1950, 2450, 3000, 3600, 4250, 4950, 5700, 6500, 7350, 8250, 9200, 10200,
            11250, 12350,
        ];
        for (const [index, xp] of reached.entries()) {
            const level = index + 1;
            assert.equal(Catalog.xpToReachLevel(level), xp);
            assert.equal(Catalog.levelForXp(xp), level);
            if (level > 1) assert.equal(Catalog.levelForXp(xp - 1), level - 1);
        }
        assert.equal(Catalog.xpForLevel(20), 0);
        assert.equal(Catalog.levelForXp(Catalog.XP_MAX), 20);
    });

    void test('a star every 1000 points past level 20', () => {
        assert.deepEqual([12350 + 999, 12350 + 2500].map(Catalog.starsForXp), [0, 2]);
    });

    void test('harder missions come at levels 3, 7 and 12', () => {
        assert.deepEqual([1, 2, 3, 6, 7, 11, 12, 20].map(Catalog.tierForLevel), [1, 1, 2, 2, 3, 3, 4, 4]);
    });

    void test('the menus show the way to the next level, and nothing past the last one', () => {
        const model = newPlayer();
        model.save.profile.xp = 300;
        assert.deepEqual(progressView(model.save).profile, {
            level: 2,
            into: 100,
            needed: 250,
            stars: 0,
            title: 'Voyageur',
        });
        model.save.profile.xp = Catalog.xpToReachLevel(20) + 10_005;
        assert.deepEqual(progressView(model.save).profile, {
            level: 20,
            into: 0,
            needed: 0,
            stars: 10,
            title: 'Astre errant',
        });
    });
});

void describe('Experience of a run', () => {
    void test('one point for 25 m, up to 80, and none for the score itself', () => {
        const model = newPlayer();
        const { xp } = ride(model, { distance: 10_000, score: 999, seconds: 600 });
        assert.deepEqual(
            Object.entries(xp).filter(([, points]) => points > 0),
            [['distance', 80]]
        );
        assert.equal(ride(model, { distance: 1010 }).xp.distance, 40);
        assert.equal(model.save.profile.xp, 120);
    });

    void test('the best chain put in the bank counts once', () => {
        const model = newPlayer();
        assert.deepEqual(
            [0, 1, 2, 3, 4, 5].map((bestCombo) => ride(model, { bestCombo }).xp.combo),
            [0, 0, 10, 20, 35, 50]
        );
    });

    void test('the report tells the new level, when there is one', () => {
        const model = newPlayer();
        assert.equal(ride(model, { distance: 2000 }).levelUp, null);
        model.save.profile.xp = 199;
        assert.equal(ride(model, { distance: 25 }).levelUp, 2);
    });

    void test('Zen earns nothing: only its time is kept, for an achievement that says nothing', () => {
        const model = newPlayer();
        const { profile, missions, records } = structuredClone(model.save);
        beginRun(model, 'zen', DUNES);
        const effects = tell(
            model,
            happened('trick', { turns: 3 }),
            happened('combo:bank', { multiplier: 5 }),
            happened('distance', { meters: 3000, t: 200, x: 3000 })
        );
        assert.deepEqual(effects, []);
        assert.equal(end(model, { distance: 3000, score: 9000, seconds: 700, bestCombo: 5 }), null);
        const { save } = model;
        assert.deepEqual([save.profile, save.missions, save.records], [profile, missions, records]);
        assert.deepEqual([save.stats.runs, save.stats.zenSeconds], [0, 700]);
        assert.deepEqual(save.achievements, ['A16']);
    });

    void test('out of a run, events earn nothing', () => {
        assert.deepEqual(tell(newPlayer(), happened('trick')), []);
    });
});

void describe('Achievements', () => {
    void test('come once, with their experience', () => {
        const model = newPlayer();
        const report = ride(model, { events: [happened('trick', { t: 1 }), happened('trick', { t: 2 })] });
        assert.deepEqual([report.achievements, report.xp.achievements], [['Premier envol'], 50]);
        assert.deepEqual(ride(model, { events: [happened('trick')] }).achievements, []);
        assert.deepEqual(model.save.achievements, ['A01']);
    });

    void test('a clean distance starts again at each fault', () => {
        const model = newPlayer();
        beginRun(model, 'libre', DUNES);
        tell(
            model,
            happened('distance', { meters: 1000, t: 60, x: 1000 }),
            happened('landing', { kind: 'difficult', t: 61, x: 1010 }),
            happened('distance', { meters: 2400, t: 150, x: 2400 })
        );
        assert.deepEqual(model.save.achievements, []);
        tell(model, happened('distance', { meters: 2600, t: 160, x: 2600 }));
        assert.deepEqual(model.save.achievements, ['A06']);
    });

    void test('a trick follows a fall within five seconds', () => {
        const model = newPlayer();
        beginRun(model, 'libre', DUNES);
        tell(model, happened('wipeout', { t: 170 }), happened('trick', { t: 176 }));
        assert.ok(!model.save.achievements.includes('A11'));
        tell(model, happened('wipeout', { t: 180 }), happened('trick', { t: 184 }));
        assert.ok(model.save.achievements.includes('A11'));
    });

    void test('two tricks of one jump are scored together: a grab at another landing does not count', () => {
        const model = newPlayer();
        const grab = (t: number) => happened('trick', { kind: 'grab', turns: 0, direction: null, t });
        beginRun(model, 'libre', DUNES);
        tell(model, happened('trick', { turns: 2, t: 40 }), grab(41));
        assert.ok(!model.save.achievements.includes('A03'));
        tell(model, happened('trick', { turns: 2, t: 50 }), grab(50));
        assert.ok(model.save.achievements.includes('A03'));
    });

    void test('acts in a row start again when one is missed', () => {
        const act = (index: number, skyway: boolean) => happened('act:end', { index, skyway, t: index * 20 });
        const model = newPlayer();
        beginRun(model, 'libre', DUNES);
        tell(model, act(0, true), act(1, true), act(2, true), act(3, true), act(4, false), act(5, true));
        assert.ok(!model.save.achievements.includes('A07'));
        tell(model, act(6, true), act(7, true), act(8, true), act(9, true));
        assert.ok(model.save.achievements.includes('A07'));
    });

    void test('a slide counts from 20 m', () => {
        const model = newPlayer();
        beginRun(model, 'libre', DUNES);
        tell(model, happened('grind:end', { length: 19.5 }));
        assert.deepEqual(model.save.achievements, []);
        tell(model, happened('grind:end', { length: 23.4 }));
        assert.deepEqual(model.save.achievements, ['A17']);
    });

    void test('the repertoire needs each kind of trick, and a back flip is one', () => {
        const kinds: EventOf<'trick'>['kind'][] = ['flip', 'grab', 'grind', 'cadence'];
        const model = newPlayer();
        const first = ride(model, { events: kinds.map((kind) => happened('trick', { kind })) });
        assert.ok(!first.achievements.includes('Répertoire'));
        const second = ride(model, { events: [happened('trick', { direction: 'back' })] });
        assert.deepEqual(second.achievements, ['Contre-salto', 'Répertoire']);
        assert.ok(second.cosmetics.includes('Répertoire'));
        assert.deepEqual(model.save.stats.trickKinds, ['flip', 'grab', 'grind', 'cadence', 'reverse']);
    });

    void test('the four landscapes: 2000 m in each, then the three challenges in each', () => {
        const save = createSave(1);
        for (const id of Catalog.ORIGINAL_LEVEL_IDS) recordOf(save, id).distance = 2100;
        const model = createModel(save);
        assert.deepEqual(save.achievements, ['A09']);
        for (const levelId of Catalog.ORIGINAL_LEVEL_IDS) {
            assert.ok(!save.achievements.includes('A10'));
            ride(model, { levelId, challenges: allDone('C01', 'C16', 'C30') });
        }
        assert.ok(save.achievements.includes('A10'));
    });

    void test('one gift brings another: the last level gives an achievement, which gives a trail', () => {
        const model = playerAt(19);
        model.save.profile.xp = Catalog.xpToReachLevel(20) - 10;
        const report = ride(model, { distance: 400 });
        assert.deepEqual([report.levelUp, report.achievements], [20, ['Voyageur accompli']]);
        assert.ok(report.cosmetics.includes('Aube nouvelle'));
    });

    void test('a hidden one only shows its name once it is reached', () => {
        const silence = ({ save }: ReturnType<typeof newPlayer>) =>
            collectionView(save).achievements.find(({ id }) => id === 'A16');
        const model = newPlayer();
        assert.deepEqual(silence(model), {
            id: 'A16',
            name: '???',
            text: 'Un succès discret.',
            xp: 0,
            unlocked: false,
        });
        beginRun(model, 'zen', DUNES);
        end(model, { seconds: 600 });
        assert.equal(silence(model)?.name, 'Silence');
    });
});
