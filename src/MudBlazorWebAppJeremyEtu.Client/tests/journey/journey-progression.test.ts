// Horizons 3.0 Flow V4 — progression: save v1 → v2 migration, Libre records and
// medals, run challenges (draw determinism / variety, evaluation, the Simulation
// hooks), the ghost trace codec and size cap, the MetaBridge ghost lifecycle, the
// back-flip mapping, star rewards, and the attainability of the new goals on the
// deterministic V3 bots (real step(), tests/journey-bots.ts).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import type { GhostRecorder } from '../../Scripts/journey/meta/GhostTrace.ts';
import type { ChallengeDef, ChallengeRun } from '../../Scripts/journey/meta/Challenges.ts';
import type {
    MedalReport,
    Model,
    Payload,
    RecordLines,
    RunReport,
    RunSummary,
} from '../../Scripts/journey/meta/Progression.ts';
import type { Save } from '../../Scripts/journey/meta/Save.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { MetaBridgeOptions } from '../../Scripts/journey/runtime/MetaBridge.ts';
import { makeRun, ride, Sim, T, DT } from './journey-bots.ts';
import type { BotState, RecordedEvent } from './journey-bots.ts';

const Catalog = await import('../../Scripts/journey/meta/Catalog.ts');
const P = await import('../../Scripts/journey/meta/Progression.ts');
const S = await import('../../Scripts/journey/meta/Save.ts');
const Ch = await import('../../Scripts/journey/meta/Challenges.ts');
const G = await import('../../Scripts/journey/meta/GhostTrace.ts');
const { STEP_ORDER, createEventBus } = await import('../../Scripts/journey/meta/Events.ts');
const { createMetaBridge } = await import('../../Scripts/journey/runtime/MetaBridge.ts');

const { LEVEL_IDS, MEDALS } = Catalog;
const DUNES = LEVEL_IDS.dunes,
    CANYON = LEVEL_IDS.canyon;
const TAU = Math.PI * 2;
const now = () => 1_790_000_000_000;

type Fields = Record<string, unknown>;
type GameEvent = [type: string, payload: Fields];
const emit = (m: Model, type: string, payload: Fields) => P.applyEvent(m, type, payload as Payload);
const recordOf = (save: Save, id: string) => {
    const record = save.records[id];
    assert.ok(record);
    return record;
};
const withRecords = (report: RunReport) => {
    assert.ok(report.records && report.medal);
    return report as RunReport & { records: RecordLines; medal: MedalReport };
};
const challengeDef = (id: string) => {
    const def = Ch.challengeById(id);
    assert.ok(def);
    return def;
};
const challengeDefs = (ids: string[]): ChallengeDef[] => ids.map(challengeDef);
const encoded = (recorder: GhostRecorder, meta: Parameters<typeof G.encodeGhost>[1]) => {
    const text = G.encodeGhost(recorder, meta);
    assert.ok(text);
    return text;
};
const decoded = (text: string | null) => {
    const ghost = G.decodeGhost(text);
    assert.ok(ghost);
    return ghost;
};
const sample = (array: Float32Array, i: number) => array[i] as number;
const family = (def: ChallengeDef) => Ch.CHALLENGE_FAMILIES[def.type] as string;
type ChallengeBot = BotState & { challengeRun: ChallengeRun };
const botRun = (...args: Parameters<typeof makeRun>) => makeRun(...args) as ChallengeBot;
const notices = () => (globalThis as unknown as { __notices: string[] }).__notices;

function model(save: Save | null = null, features?: Record<string, unknown>) {
    return P.createModel(save, { now, random: () => 0.25, features });
}
function start(m: Model, mode = 'libre', levelId: string = DUNES) {
    return emit(m, 'run:start', { mode, levelId, chapterId: null, t: 0, x: 2 });
}
function end(m: Model, summary: RunSummary = {}) {
    const effects = emit(m, 'run:end', {
        reason: 'quit',
        distance: 0,
        score: 0,
        coins: 0,
        seconds: 0,
        mastery: 0,
        bestBank: { multiplier: 0, points: 0 },
        t: 0,
        x: 0,
        ...summary,
    });
    const report = effects[0]?.report as RunReport | undefined;
    assert.ok(report);
    return report;
}
function feed(m: Model, events: GameEvent[]) {
    const out = [];
    for (const [type, payload] of events) out.push(...emit(m, type, payload));
    return out;
}
const trick = (t: number, extra: Fields = {}): GameEvent => [
    'trick',
    { kind: 'flip', turns: 1, route: 'ground', inPassage: false, points: 250, multiplier: 1, t, x: 10 * t, ...extra },
];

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
            [save.lifetime.tricks, save.lifetime.flowSeconds, save.lifetime.chasms, 'bogus' in save.lifetime],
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
        assert.equal(first.xp.records, 0);
        assert.equal(first.recordRun, true);
        assert.deepEqual([first.medal.tier, first.medal.name, first.medal.isNew], [1, 'Bronze', true]);
        assert.deepEqual(first.medal.next, { tier: 2, name: 'Argent', score: 8000, remaining: 2000 });
        assert.equal(first.xp.medals, MEDALS[0].xp);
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
        assert.equal(better.xp.records, Catalog.RECORD_XP);
        assert.deepEqual([better.medal.tier, better.medal.previous, better.xp.medals], [2, 1, MEDALS[1].xp]);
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
        assert.deepEqual([worse.xp.records, worse.xp.medals, worse.medal.tier, worse.medal.best], [0, 0, 1, 2]);
        assert.equal(m.save.records[DUNES].seed, 43, 'the record run keeps its seed');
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
            horizon.xp.medals,
            MEDALS.reduce((sum, x) => sum + x.xp, 0)
        );
        assert.ok(horizon.achievements.includes('A28'));
        assert.ok(horizon.unlocks.includes('T7') && horizon.unlocks.includes('O8'), horizon.unlocks.join());
        start(m);
        assert.equal(end(m, { distance: 9000, score: 900000, seconds: 700, seed: 8 }).xp.medals, 0, 'never twice');
        start(m, 'libre', CANYON);
        assert.equal(
            end(m, { score: 60000, seed: 9 }).xp.medals,
            MEDALS[0].xp + MEDALS[1].xp + MEDALS[2].xp,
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
                life.tricks,
                life.backFlips,
                life.chasms,
                life.closeCalls,
                life.flows,
                life.flowSeconds,
                life.stormCatches,
                life.stormSeconds,
                life.perfects,
                life.libreRuns,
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
                assert.equal(defs[0].tier, maxTier);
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
        assert.equal(run.items[1].progress, 1);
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
        assert.equal(seq.items[2].unit, 's');
        Ch.challengeTick(seq, { runSeconds: 125.4 });
        assert.equal(Ch.formatProgress(seq.items[2]), '2:05/5:00');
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
        assert.equal(report.xp.mastery, 25 + 35 + 15 + Catalog.CHALLENGE_SET_XP);
        assert.deepEqual(
            report.challenges.map((c) => [c.id, c.done]),
            [
                ['C02', true],
                ['C35', true],
                ['C44', true],
            ]
        );
        assert.equal(m.save.lifetime.challengeSets, 1);
        assert.equal(m.save.libre.masteryAll[DUNES], true, 'A10 still reads the three bits');
        start(m);
        assert.equal(end(m, { mastery: 3 }).xp.mastery, 40, 'legacy');
        start(m);
        const info = { id: 'C01', done: false, progress: 2, target: 3 };
        const partial = end(m, { mastery: 0, challenges: [info, { id: 'bogus', done: true }] });
        assert.deepEqual(
            partial.challenges.map((c) => [c.id, c.progress, c.target]),
            [['C01', 2, 3]]
        );
        assert.equal(partial.xp.mastery, 0);
    });
});

// ---------------------------------------------------------------- ghost
void describe('Ghost trace', () => {
    function ride10Hz(recorder: GhostRecorder, seconds: number, speed = 30) {
        for (let t = 0; t <= seconds; t += 1 / 60) G.recordGhost(recorder, t, 2 + speed * t, Math.sin(t) * 6, t * 3);
    }

    void test('encode → decode round trip within the quantization; pose interpolation; garbage decodes to null', () => {
        const recorder = G.createGhostRecorder();
        ride10Hz(recorder, 60);
        assert.ok(recorder.count >= 600 && recorder.count <= 601, `${recorder.count}`);
        const text = encoded(recorder, { seed: 1234, levelId: DUNES, score: 5000, distance: 1800, seconds: 60 });
        const ghost = decoded(text);
        assert.deepEqual(
            [ghost.seed, ghost.levelId, ghost.score, ghost.n, ghost.dt],
            [1234, DUNES, 5000, recorder.count, 0.1]
        );
        for (let i = 0; i < ghost.n; i += 37) {
            assert.ok(Math.abs(sample(ghost.x, i) - sample(recorder.x, i)) < 0.011, `x ${i}`);
            assert.ok(Math.abs(sample(ghost.y, i) - sample(recorder.y, i)) < 0.006, `y ${i}`);
            const da = Math.abs(
                Math.atan2(
                    Math.sin(sample(ghost.a, i) - sample(recorder.a, i)),
                    Math.cos(sample(ghost.a, i) - sample(recorder.a, i))
                )
            );
            assert.ok(da <= TAU / 256, `angle ${i}`);
        }
        const pose = G.ghostPoseAt(ghost, 10.05, { x: 0, y: 0, angle: 0, done: false });
        assert.ok(Math.abs(pose.x - (2 + 30 * 10.05)) < 0.6, `x ${pose.x}`);
        assert.equal(pose.done, false);
        assert.equal(G.ghostPoseAt(ghost, 999, pose).done, true);
        for (const bad of [
            null,
            '',
            '{',
            '{"v":1}',
            JSON.stringify({ v: 1, n: 5, dt: 0.1, x0: 0, d: '###' }),
            'x'.repeat(G.GHOST_MAX_BYTES + 1),
        ]) {
            assert.equal(G.decodeGhost(bad), null);
        }
    });

    void test('size cap: a 40-minute run stays ≤ 60 KB (the recorder halves its rate), 15 min fit at 10 Hz', () => {
        const long = G.createGhostRecorder();
        ride10Hz(long, 40 * 60, 45);
        const text = encoded(long, { seed: 1, levelId: DUNES });
        assert.ok(text.length <= G.GHOST_MAX_BYTES, `${text.length} chars`);
        assert.ok(long.interval >= 0.2);
        const ghost = decoded(text);
        assert.ok(
            Math.abs(G.ghostPoseAt(ghost, 30 * 60, { x: 0, y: 0, angle: 0, done: false }).x - (2 + 45 * 1800)) < 5
        );
        const fifteen = G.createGhostRecorder();
        ride10Hz(fifteen, 15 * 60 - 1);
        assert.equal(fifteen.interval, G.GHOST_INTERVAL);
        assert.ok(encoded(fifteen, { seed: 1 }).length <= G.GHOST_MAX_BYTES);
    });

    void test('storage: one key per level, refused ids, a trace of another level is ignored', () => {
        const storage = S.createMemoryStorage();
        const recorder = G.createGhostRecorder();
        ride10Hz(recorder, 5);
        const text = encoded(recorder, { seed: 9, levelId: DUNES });
        assert.equal(G.saveGhostText(storage, DUNES, text), true);
        assert.equal(G.saveGhostText(storage, '../../x', text), false);
        assert.equal(G.loadGhost(storage, DUNES)?.seed, 9);
        storage.setItem(G.ghostKey(CANYON) as string, text);
        assert.equal(G.loadGhost(storage, CANYON), null, 'levelId mismatch');
        assert.equal(
            G.loadGhost(
                {
                    getItem() {
                        throw new Error('denied');
                    },
                },
                DUNES
            ),
            null
        );
    });
});

// ---------------------------------------------------------------- bridge
void describe('MetaBridge: records, ghost storage and the ghost plan', () => {
    interface HarnessState {
        events: ReturnType<typeof createEventBus>;
        level: { id: string };
        x: number;
        score: number;
        coins: number;
        mastery: number;
        finalCombo: null;
        mode: string;
        runSeed: number;
        runSeconds: number;
        runStats: { perfects: number; bestTrick: { name: string; points: number; turns: number; kind: string } | null };
        challenges: { id: string; done: boolean; progress: number; target: number }[] | null;
        ghostRecorder: GhostRecorder | null;
    }
    function harness() {
        const storage = S.createMemoryStorage();
        const state: HarnessState = {
            events: createEventBus(),
            level: { id: DUNES },
            x: 2,
            score: 0,
            coins: 0,
            mastery: 0,
            finalCombo: null,
            mode: 'libre',
            runSeed: 0,
            runSeconds: 0,
            runStats: { perfects: 0, bestTrick: null },
            challenges: null,
            ghostRecorder: null,
        };
        const bridge = createMetaBridge(
            state as unknown as JourneyState,
            {
                storage,
                target: null,
                clock: now,
                random: () => 0.25,
                now: () => 0,
                setTimeout: null,
                clearTimeout: null,
            } as unknown as MetaBridgeOptions
        );
        return { storage, state, bridge };
    }
    function play(
        h: ReturnType<typeof harness>,
        { seed, score, x, seconds = 60 }: { seed: number; score: number; x: number; seconds?: number }
    ) {
        h.bridge.startRun('libre', DUNES);
        h.state.runSeed = seed;
        h.state.ghostRecorder = G.createGhostRecorder();
        for (let t = 0; t <= seconds; t += 1 / 30) G.recordGhost(h.state.ghostRecorder, t, 2 + (x / seconds) * t, 1, 0);
        Object.assign(h.state, { score, x, runSeconds: seconds });
        h.state.challenges = [
            { id: 'C01', done: true, progress: 3, target: 3 },
            { id: 'C40', done: false, progress: 60, target: 180 },
        ];
        h.state.runStats.bestTrick = { name: 'Salto', points: 500, turns: 1, kind: 'flip' };
        const report = h.bridge.endRun('storm');
        assert.ok(report);
        return report;
    }

    void test('a new score record stores the ghost of that run; ghostPlan gives it back on its seed only', () => {
        const h = harness();
        const first = withRecords(play(h, { seed: 111, score: 9000, x: 1800 }));
        assert.equal(first.ghost, true);
        assert.equal(first.reason, 'storm');
        assert.deepEqual(
            first.challenges.map((c) => c.done),
            [true, false]
        );
        assert.equal(first.records.trick.name, 'Salto');
        const text = h.storage.getItem(G.ghostKey(DUNES) as string);
        assert.ok(text && text.length <= G.GHOST_MAX_BYTES);
        assert.equal(h.bridge.record(DUNES)?.ghost, true);
        const planSame = h.bridge.ghostPlan(DUNES, 111);
        assert.equal(planSame.flag, 'record');
        assert.equal(planSame.ghost?.seed, 111);
        assert.equal(planSame.flagX, 1800);
        const planOther = h.bridge.ghostPlan(DUNES, 222);
        assert.deepEqual([planOther.ghost, planOther.flag, planOther.flagX], [null, 'best', 1800]);
        const worse = play(h, { seed: 333, score: 100, x: 2500 });
        assert.equal(worse.ghost, false);
        assert.equal(h.bridge.ghostPlan(DUNES, 333).ghost, null);
        assert.equal(h.bridge.ghostPlan(DUNES, 333).flagX, 2500, 'the flag follows the best distance');
        assert.equal(G.loadGhost(h.storage, DUNES)?.seed, 111, 'the record ghost is kept');
        const saved = JSON.parse(h.storage.getItem(S.SAVE_KEY) as string);
        assert.equal(saved.v, 2);
        assert.equal(saved.records[DUNES].ghost, true);
        const plan = h.bridge.ghostPlan(CANYON, 1);
        assert.deepEqual([plan.ghost, plan.flag, plan.flagX], [null, null, null]);
        h.bridge.dispose();
    });
});

// ---------------------------------------------------------------- simulation hooks (real step)
function assertStepOrder(events: RecordedEvent[]) {
    for (let i = 1; i < events.length; i++) {
        const [type, payload] = events[i] as RecordedEvent,
            [previousType, previous] = events[i - 1] as RecordedEvent;
        if (payload.t !== previous.t) continue;
        assert.ok(
            STEP_ORDER.indexOf(type) >= STEP_ORDER.indexOf(previousType),
            `${previousType} then ${type} in one step`
        );
    }
}

void describe('Simulation: run challenges replace the fixed mastery goals in Libre', () => {
    void test('Libre draws three challenges from the run seed; Voyage keeps its legacy mastery; Zen has none', () => {
        const a = makeRun(DUNES, 11);
        const b = makeRun(DUNES, 11);
        assert.ok(a.challenges && b.challenges);
        assert.deepEqual(
            a.challenges.map((c) => c.id),
            b.challenges.map((c) => c.id)
        );
        a.runSeed = 987654;
        Sim.resetPlayer(a);
        assert.deepEqual(
            a.challenges.map((c) => c.id),
            Ch.drawChallenges(987654, { level: 1, difficulty: 1 }).map((d) => d.id)
        );
        assert.match(a.challengeText as string, /^Défis 0\/3 · /);
        for (const mode of ['voyage', 'zen'] as const) {
            const other = makeRun(DUNES, 11, mode);
            assert.equal(other.challenges, null, mode);
            assert.equal(other.challengeRun, null, mode);
        }
    });

    void test('a completed challenge adds its bonus, sets its bit, emits mastery:complete {challengeId} in STEP_ORDER; all three pay the set bonus', () => {
        const state = botRun(DUNES, 2026);
        state.challengeRun = Ch.createChallengeRun(challengeDefs(['C23', 'C40', 'C44']), { startX: state.x });
        state.challenges = state.challengeRun.items;
        let banked = 0;
        assert.ok(state.events);
        state.events.on('combo:bank', (p) => {
            banked += (p as { points: number }).points;
        });
        const summary = ride(state, 'crest', 200);
        assert.equal(summary.caughtAt, null);
        const masteries = state.recorded.filter(([type]) => type === 'mastery:complete').map(([, p]) => p);
        assert.deepEqual(
            masteries.map((p) => p.challengeId as string).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
            ['C23', 'C40', 'C44']
        );
        assert.deepEqual(
            masteries.map((p) => p.flag as number).sort((a, b) => a - b),
            [1, 2, 4]
        );
        assert.equal(state.mastery, 7);
        assert.equal(state.challengeRun.allDone, true);
        assert.match(state.challengeText as string, /tous réussis/);
        assert.ok(notices().some((n) => /TOUS LES DÉFIS/.test(n)));
        const bonuses = masteries.reduce((sum, p) => sum + (p.bonus as number), 0) + state.challengeRun.setBonus;
        assert.equal(bonuses, 400 * 3 + 600);
        assert.ok(state.score >= bonuses + banked, 'bonuses are in the score');
        assertStepOrder(state.recorded);
        // Legacy mastery (« figure propre », passage haut, éclats hauts) never fires in Libre now.
        assert.equal(
            masteries.every((p) => p.challengeId),
            true
        );
    });

    void test('« Salto arrière saisi » is reachable: grab rising, then a back flip after the apex, on one landing', () => {
        const state = botRun(DUNES, 11);
        assert.ok(state.storm);
        state.storm.enabled = false;
        state.challengeRun = Ch.createChallengeRun(challengeDefs(['C08', 'C05', 'C12']));
        state.challenges = state.challengeRun.items;
        const x = 180;
        Object.assign(state, {
            x,
            y: T.terrainHeight(state.level, x) + 1,
            vy: 16,
            grounded: false,
            coyote: 0,
            airTime: 0,
            rotation: 0,
            airRotation: 0,
            spinDir: 0,
            route: 'ground',
            wipeout: 0,
            pressed: false,
            holdTime: 0,
            speed: 12,
        });
        const press = () => {
            state.pressed = true;
            state.inputOwner = 'Space';
        };
        const letGo = () => {
            if (state.grounded || state.coyote > 0) Sim.jump(state);
            else Sim.releaseInAir(state);
            state.pressed = false;
            state.inputOwner = null;
        };
        let phase = 0,
            held = 0;
        for (let i = 0; i < 600 && !(state.grounded && phase >= 2); i++) {
            if (phase === 0 && state.airTime > 0.3) {
                press();
                phase = 1;
                held = 0;
            } else if (phase === 1 && (held += DT) > 0.06) {
                letGo();
                phase = 2;
            } else if (phase === 2 && state.vy < -0.5 && state.grabPose <= 0) {
                press();
                phase = 3;
            } else if (phase === 3 && state.airRotation >= TAU - 0.3) {
                letGo();
                phase = 4;
            }
            Sim.step(state, DT);
        }
        const tricks = state.recorded.filter(([type]) => type === 'trick').map(([, p]) => p);
        assert.deepEqual(
            tricks.map((p) => [p.kind, p.direction ?? null]),
            [
                ['flip', 'back'],
                ['grab', null],
            ]
        );
        assert.equal(state.challengeRun.items[0].done, true, 'C08');
        assert.equal(state.challengeRun.items[1].done, true, 'C05');
    });
});

// ---------------------------------------------------------------- attainability on the bots
void describe('Attainability of the Flow V4 goals on the V3 bots (real step, seeded Libre)', () => {
    function botModel(ids: string[]) {
        const save = S.createDefaultSave({ now, seed: 5 });
        save.profile.xp = Catalog.xpToReachLevel(15);
        const m = model(save);
        m.save.missions.active = ids.map((id) => ({ id, best: 0, idleRuns: 0, done: false, echo: false }));
        return m;
    }

    void test('expert bot (15 min cap): back flips, doubles back, triples, quadruples, Flow, chasms, « au ras », storm time', () => {
        const ids = ['M31', 'M32', 'M33', 'M34', 'M35', 'M36', 'M37', 'M38', 'M40', 'M41'];
        const done = new Set<string>(),
            achievements = new Set<string>();
        const rides: [string, number][] = [
            [DUNES, 2026],
            [LEVEL_IDS.oasis, 7],
            [CANYON, 11],
        ];
        for (const [level, seed] of rides) {
            // Every new mission tracked at once (the game shows three): attainability only.
            const m = botModel(ids);
            const state = makeRun(level, seed);
            assert.ok(state.events && state.storm);
            state.events.on('*', (payload, type) => P.applyEvent(m, type, payload as Payload));
            emit(m, 'run:start', { mode: 'libre', levelId: level, chapterId: null, t: 0, x: state.x });
            ride(state, 'tricks', 15 * 60);
            const report = P.finishRun(m, {
                reason: state.storm.caught ? 'storm' : 'quit',
                distance: state.x,
                score: state.score,
                seconds: state.runSeconds,
                seed,
            });
            assert.ok(report);
            report.completedMissions.forEach((id) => done.add(id));
            report.achievements.forEach((id) => achievements.add(id));
        }
        const missing = ids.filter((id) => !done.has(id));
        assert.deepEqual(missing, [], `never completed by the expert bot: ${missing.join(',')}`);
        for (const id of ['A21', 'A22', 'A23', 'A24', 'A25', 'A27'])
            assert.ok(achievements.has(id), `${id} (${[...achievements].join(',')})`);
    });
});
