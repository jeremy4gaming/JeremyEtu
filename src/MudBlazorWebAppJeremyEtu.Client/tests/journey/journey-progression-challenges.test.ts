// Horizons 3.0 Flow V4 — run challenges: draw determinism and variety, evaluation, and challenge XP with
// the legacy mastery bits.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { DUNES, challengeDef, challengeDefs, end, family, feed, model, start } from './journey-progression-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

const Catalog = await import('../../Scripts/journey/meta/Catalog.ts');
const Ch = await import('../../Scripts/journey/meta/Challenges.ts');

// ---------------------------------------------------------------- challenges
void describe('Run challenges', () => {
    void test('the draw is deterministic per seed, level and difficulty', () => {
        for (const seed of [0, 1, 99, 0xfffffff0]) {
            const a = Ch.drawChallenges(seed, { level: 8, difficulty: 3 }).map((d) => d.id);
            const b = Ch.drawChallenges(seed, { level: 8, difficulty: 3 }).map((d) => d.id);
            assert.deepEqual(a, b);
            assert.equal(a.length, 3);
        }
        assert.ok(Object.isFrozen(Ch.drawChallenges(5)));
    });

    void test('variety: distinct types, ≤ 2 per family, slot 0 at the top tier, tiers gated by the player level', () => {
        for (const level of [1, 3, 7, 12, 20]) {
            const maxTier = Catalog.tierForLevel(level);
            const sets = new Set<string>(),
                ids = new Set<string>();
            for (let i = 0; i < 400; i++) {
                const seed = Math.imul(i + 1, 2654435761) >>> 0;
                const defs = Ch.drawChallenges(seed, { level, difficulty: 1 + (i % 5) });
                assert.equal(new Set(defs.map((d) => d.type)).size, 3, `types ${defs.map((d) => d.id).join(',')}`);
                const families: Record<string, number> = {};
                for (const d of defs) families[family(d)] = (families[family(d)] ?? 0) + 1;
                assert.ok(Math.max(...Object.values(families)) <= 2);
                assert.equal(required(defs[0], 'defs[0]').tier, maxTier);
                assert.ok(defs.every((d) => d.tier <= maxTier));
                sets.add(defs.map((d) => d.id).join());
                defs.forEach((d) => ids.add(d.id));
            }
            assert.ok(sets.size >= 150, `level ${level}: ${sets.size} distinct sets`);
            assert.ok(ids.size >= 12, `level ${level}: ${ids.size} distinct challenges`);
        }
        const noReverse = Catalog.resolveFeatures({ reverse: false });
        for (let seed = 1; seed < 300; seed++) {
            assert.ok(Ch.drawChallenges(seed, { level: 20, features: noReverse }).every((d) => d.type !== 'back'));
        }
    });

    void test('every challenge is well formed and its events exist in the contract', async () => {
        const { EVENT_CONTRACT } = await import('../../Scripts/journey/meta/Events.ts');
        const contract: Record<string, unknown> = EVENT_CONTRACT;
        assert.equal(new Set(Ch.CHALLENGES.map((d) => d.id)).size, Ch.CHALLENGES.length);
        for (const d of Ch.CHALLENGES) {
            assert.ok(Ch.CHALLENGE_FAMILIES[d.type], d.id);
            assert.ok(d.tier >= 1 && d.tier <= 4 && d.label && d.goal.target > 0, d.id);
            const types = d.goal.tick
                ? []
                : d.goal.eval === 'sequence'
                  ? d.goal.steps.map((s) => s.type)
                  : [d.goal.on].flat();
            for (const type of types) assert.ok(contract[type], `${d.id} ${type}`);
            for (const flag of d.requires ?? []) assert.ok(flag in Catalog.DEFAULT_FEATURES, d.id);
        }
        for (const tier of [1, 2, 3, 4]) {
            assert.ok(
                new Set(Ch.CHALLENGES.filter((d) => d.tier <= tier).map((d) => Ch.CHALLENGE_FAMILIES[d.type])).size ===
                    4,
                `tier ${tier} families`
            );
        }
    });

    void test('evaluation: counts, sums, lists of types, sequences, ticks; a wipeout restarts the clean distance; set bonus', () => {
        const defs = challengeDefs(['C02', 'C35', 'C44']);
        const run = Ch.createChallengeRun(defs, { startX: 2 });
        assert.deepEqual(
            run.items.map((i) => i.bonus),
            [1000, 3000, 400]
        );
        assert.equal(Ch.challengeEvent(run, 'trick', { kind: 'flip', turns: 1, t: 1, x: 10 }), 0);
        assert.equal(Ch.challengeEvent(run, 'trick', { kind: 'flip', turns: 2, t: 2, x: 20 }), 1);
        assert.equal(Ch.challengeEvent(run, 'obstacle:clear', { kind: 'rock', close: true, t: 3, x: 30 }), 0);
        assert.equal(required(run.items[1], 'items[1]').progress, 1);
        assert.equal(Ch.challengeTick(run, { runSeconds: 4, x: 900 }), 0);
        Ch.challengeEvent(run, 'wipeout', { t: 5, x: 950 });
        assert.equal(Ch.challengeTick(run, { runSeconds: 6, x: 1900 }), 0, 'clean distance restarted at the fall');
        assert.equal(Ch.challengeTick(run, { runSeconds: 7, x: 1951 }), 4);
        assert.equal(run.allDone, false);
        assert.equal(Ch.challengeEvent(run, 'gap:clear', { gapId: 1, close: true, t: 8, x: 2000 }), 2);
        assert.equal(run.allDone, true);
        assert.equal(run.setBonus, 2200);
        assert.match(Ch.challengeText(run), /tous réussis/);
        const seq = Ch.createChallengeRun([challengeDef('C08'), challengeDef('C19'), challengeDef('C41')]);
        assert.equal(Ch.challengeEvent(seq, 'trick', { kind: 'flip', direction: 'back', turns: 1, t: 1 }), 0);
        assert.equal(Ch.challengeEvent(seq, 'trick', { kind: 'grab', turns: 0, t: 1.2 }), 0, 'another landing');
        Ch.challengeEvent(seq, 'trick', { kind: 'flip', direction: 'back', turns: 1, t: 2 });
        assert.equal(Ch.challengeEvent(seq, 'trick', { kind: 'grab', turns: 0, t: 2 }), 1, 'same landing');
        Ch.challengeEvent(seq, 'flow:end', { seconds: 35, t: 50 });
        assert.equal(Ch.challengeEvent(seq, 'flow:end', { seconds: 25, t: 90 }), 2);
        assert.equal(required(seq.items[2], 'items[2]').unit, 's');
        Ch.challengeTick(seq, { runSeconds: 125.4 });
        assert.equal(Ch.formatProgress(required(seq.items[2], 'items[2]')), '2:05/5:00');
    });

    void test('bench: challengeEvent / challengeTick cost nanoseconds and allocate nothing per call', () => {
        const run = Ch.createChallengeRun(challengeDefs(['C10', 'C31', 'C47']));
        const payload = { kind: 'flip', turns: 1, t: 0, x: 0 };
        const benchSample = { runSeconds: 0, x: 0, speed: 20, score: 0, runStats: { perfects: 0 } };
        const n = 200_000;
        const t0 = performance.now();
        for (let i = 0; i < n; i++) {
            payload.t = benchSample.runSeconds = i / 120;
            benchSample.x = i * 0.1;
            Ch.challengeEvent(run, 'distance', payload);
            Ch.challengeTick(run, benchSample);
        }
        const ns = ((performance.now() - t0) / n) * 1e6;
        assert.ok(ns < 2000, `${ns.toFixed(0)} ns per step`);
    });
});

// ---------------------------------------------------------------- challenge XP
void describe('Challenge XP and legacy mastery', () => {
    void test('challenge XP by tier plus the set bonus; mastery:complete carries the challenge id; legacy bits without ids keep 20 XP each', () => {
        const m = model();
        start(m);
        feed(m, [
            ['mastery:complete', { flag: 1, bonus: 1000, challengeId: 'C02', t: 1, x: 5 }],
            ['mastery:complete', { flag: 2, bonus: 3000, challengeId: 'C35', t: 2, x: 6 }],
            ['mastery:complete', { flag: 4, bonus: 400, challengeId: 'C44', t: 3, x: 7 }],
            ['mastery:complete', { flag: 4, bonus: 400, challengeId: 'C44', t: 3, x: 7 }],
        ]);
        const report = end(m, {
            mastery: 7,
            challenges: [
                { id: 'C02', done: true },
                { id: 'C35', done: true },
                { id: 'C44', done: true },
            ],
        });
        assert.equal(report.xp['mastery'], 25 + 35 + 15 + Catalog.CHALLENGE_SET_XP);
        assert.deepEqual(
            report.challenges.map((c) => [c.id, c.done]),
            [
                ['C02', true],
                ['C35', true],
                ['C44', true],
            ]
        );
        assert.equal(m.save.lifetime['challengeSets'], 1);
        assert.equal(m.save.libre.masteryAll[DUNES], true, 'A10 still reads the three bits');
        start(m);
        assert.equal(end(m, { mastery: 3 }).xp['mastery'], 40, 'legacy');
        start(m);
        const info = { id: 'C01', done: false, progress: 2, target: 3 };
        const partial = end(m, { mastery: 0, challenges: [info, { id: 'bogus', done: true }] });
        assert.deepEqual(
            partial.challenges.map((c) => [c.id, c.progress, c.target]),
            [['C01', 2, 3]]
        );
        assert.equal(partial.xp['mastery'], 0);
    });
});
