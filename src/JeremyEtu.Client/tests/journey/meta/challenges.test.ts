// The challenges of a run of Libre: their draw, how a run completes them, and what they give.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tierForLevel } from '../../../Scripts/journey/meta/catalog.ts';
import {
    CHALLENGES,
    CHALLENGE_FAMILIES,
    challengeBonus,
    challengeEvent,
    challengeText,
    challengeTick,
    drawChallenges,
    formatProgress,
    setBonus,
    type Challenge,
    type Gauges,
} from '../../../Scripts/journey/meta/challenges.ts';
import type { RunEvent } from '../../../Scripts/journey/meta/events.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { happened } from '../support/events.ts';
import { allDone, challengesOf } from './challenge-helpers.ts';
import { newPlayer, ride } from './helpers.ts';

const idsOf = (challenges: readonly Challenge[]) => challenges.map(({ def }) => def.id);

void describe('Draw of the challenges', () => {
    void test('three, always the same for one seed, one level and one landscape', () => {
        for (const seed of [0, 1, 99, 0xfffffff0]) {
            const drawn = drawChallenges(seed, { level: 8, difficulty: 3 });
            assert.equal(drawn.length, 3);
            assert.deepEqual(drawChallenges(seed, { level: 8, difficulty: 3 }), drawn);
        }
    });

    void test('varied, and never harder than the level allows', () => {
        for (const level of [1, 3, 7, 12, 20]) {
            const highest = tierForLevel(level);
            const draws = Array.from({ length: 400 }, (_, index) =>
                drawChallenges(Math.imul(index + 1, 2654435761) >>> 0, { level, difficulty: 1 + (index % 5) })
            );
            for (const drawn of draws) {
                const names = drawn.map(({ id }) => id).join();
                assert.equal(new Set(drawn.map(({ type }) => type)).size, 3, names);
                assert.ok(new Set(drawn.map(({ type }) => CHALLENGE_FAMILIES[type])).size >= 2, names);
                assert.equal(drawn[0]?.tier, highest, names);
                assert.ok(
                    drawn.every(({ tier }) => tier <= highest),
                    names
                );
            }
            const distinct = new Set(draws.map((drawn) => drawn.map(({ id }) => id).join()));
            assert.ok(distinct.size >= 150, `level ${level}: ${distinct.size} draws`);
            assert.ok(new Set(draws.flat()).size >= 12, `level ${level}`);
        }
    });

    void test('the easy ones already cover the four families', () => {
        assert.equal(new Set(CHALLENGES.map(({ id }) => id)).size, CHALLENGES.length);
        const easy = CHALLENGES.filter(({ tier }) => tier === 1);
        assert.equal(new Set(easy.map(({ type }) => CHALLENGE_FAMILIES[type])).size, 4);
    });
});

void describe('Challenges during a run', () => {
    const NOTHING: Gauges = { time: 0, speed: 0, score: 0, perfects: 0, clean: 0 };

    void test('events and gauges bring them closer, until the three are done', () => {
        const challenges = challengesOf('C02', 'C35', 'C44');
        const [, close, clean] = challenges;
        const told = (event: RunEvent) => idsOf(challengeEvent(challenges, event));
        const reads = (gauges: Partial<Gauges>) => idsOf(challengeTick(challenges, { ...NOTHING, ...gauges }));

        assert.deepEqual(told(happened('trick', { turns: 1 })), []);
        assert.deepEqual(told(happened('trick', { turns: 2 })), ['C02']);
        assert.deepEqual(told(happened('trick', { turns: 2 })), [], 'once');
        assert.deepEqual(told(happened('obstacle:clear', { close: true })), []);
        assert.equal(close?.progress, 1);
        assert.deepEqual(reads({ clean: 898.7 }), []);
        assert.deepEqual(reads({ clean: 10 }), [], 'after a fall');
        assert.equal(clean?.progress, 898, 'the best so far stays');
        assert.deepEqual(reads({ clean: 1000 }), ['C44']);
        assert.equal(challengeText(challenges), 'Défis 2/3 · 2 AU RAS ! en une course · 1/2');
        assert.deepEqual(told(happened('gap:clear', { close: true })), ['C35']);
        assert.equal(challengeText(challenges), 'Défis 3/3 · tous réussis');
    });

    void test('one that wants two tricks of the same jump', () => {
        const challenges = challengesOf('C08');
        const back = (t: number) => happened('trick', { direction: 'back', t });
        const grab = (t: number) => happened('trick', { kind: 'grab', turns: 0, direction: null, t });
        const told = (event: RunEvent) => challengeEvent(challenges, event).length;
        assert.deepEqual([back(1), grab(1.2), back(2), grab(2)].map(told), [0, 0, 0, 1]);
    });

    void test('one that adds seconds up', () => {
        const challenges = challengesOf('C19');
        const told = (seconds: number) => challengeEvent(challenges, happened('flow:end', { seconds })).length;
        assert.deepEqual([35, 25].map(told), [0, 1]);
    });

    void test('their progress in words', () => {
        const shown = (id: string, gauges: Partial<Gauges>) => {
            const challenges = challengesOf(id);
            challengeTick(challenges, { ...NOTHING, ...gauges });
            return formatProgress(required(challenges[0], id));
        };
        assert.equal(shown('C41', { time: 125.4 }), '2:05/5:00');
        assert.equal(shown('C20', { speed: 12.9 }), '12/30 m/s');
        assert.equal(shown('C47', { clean: 1234 }), '1\u202F234/10\u202F000');
        assert.equal(challengeText(challengesOf('C02', 'C35')), 'Défis 0/2 · Réussis un double salto');
    });
});

void describe('What the challenges give', () => {
    void test('points for each, and half as much again for the three', () => {
        const challenges = challengesOf('C02', 'C35', 'C44');
        assert.deepEqual(challenges.map(challengeBonus), [1000, 3000, 400]);
        assert.equal(setBonus(challenges), 2200);
    });

    void test('experience by tier, and more for the three', () => {
        const model = newPlayer();
        const { xp, libre } = ride(model, { challenges: allDone('C02', 'C35', 'C44') });
        assert.equal(xp.challenges, 25 + 35 + 15 + 30);
        assert.deepEqual(
            libre?.challenges.map(({ done, progress }) => [done, progress]),
            [
                [true, null],
                [true, null],
                [true, null],
            ]
        );
        assert.deepEqual([model.save.lifetime.challenges, model.save.lifetime.challengeSets], [3, 1]);
    });

    void test('the report tells how far the others went, unless it is all or nothing', () => {
        const challenges = challengesOf('C01', 'C02');
        challengeEvent(challenges, happened('trick'));
        assert.deepEqual(ride(newPlayer(), { challenges }).libre?.challenges, [
            { label: 'Réussis 3 saltos', done: false, progress: '1/3', xp: 15 },
            { label: 'Réussis un double salto', done: false, progress: null, xp: 25 },
        ]);
    });
});
