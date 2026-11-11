// Horizons 3.0 Flow V4 — the Simulation hooks (real step(), tests/journey-bots.ts): run challenges in Libre,
// the back flip reachable on one landing, and attainability of the new goals on the V3 bots.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { DT, Sim, T, makeRun, ride } from './journey-bots.ts';
import type { RecordedEvent } from './journey-bots.ts';
import type { Payload } from '../../Scripts/journey/meta/Progression.ts';
import { CANYON, DUNES, TAU, botRun, challengeDefs, emit, model, now, notices } from './journey-progression-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

const Catalog = await import('../../Scripts/journey/meta/Catalog.ts');
const P = await import('../../Scripts/journey/meta/Progression.ts');
const S = await import('../../Scripts/journey/meta/Save.ts');
const Ch = await import('../../Scripts/journey/meta/Challenges.ts');
const { STEP_ORDER } = await import('../../Scripts/journey/meta/Events.ts');

const { LEVEL_IDS } = Catalog;

// ---------------------------------------------------------------- simulation hooks (real step)
function assertStepOrder(events: RecordedEvent[]) {
    for (let i = 1; i < events.length; i++) {
        const [type, payload] = required(events[i], `recorded event ${i}`),
            [previousType, previous] = required(events[i - 1], `recorded event ${i - 1}`);
        if (payload['t'] !== previous['t']) continue;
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
        assert.ok(a.challengeText);
        assert.match(a.challengeText, /^Défis 0\/3 · /);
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
            masteries.map((p) => p['challengeId'] as string).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
            ['C23', 'C40', 'C44']
        );
        assert.deepEqual(
            masteries.map((p) => p['flag'] as number).sort((a, b) => a - b),
            [1, 2, 4]
        );
        assert.equal(state.mastery, 7);
        assert.equal(state.challengeRun.allDone, true);
        assert.ok(state.challengeText);
        assert.match(state.challengeText, /tous réussis/);
        assert.ok(notices().some((n) => /TOUS LES DÉFIS/.test(n)));
        const bonuses = masteries.reduce((sum, p) => sum + (p['bonus'] as number), 0) + state.challengeRun.setBonus;
        assert.equal(bonuses, 400 * 3 + 600);
        assert.ok(state.score >= bonuses + banked, 'bonuses are in the score');
        assertStepOrder(state.recorded);
        // Legacy mastery (« figure propre », passage haut, éclats hauts) never fires in Libre now.
        assert.equal(
            masteries.every((p) => p['challengeId']),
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
            tricks.map((p) => [p['kind'], p['direction'] ?? null]),
            [
                ['flip', 'back'],
                ['grab', null],
            ]
        );
        assert.equal(required(state.challengeRun.items[0], 'challenge C08').done, true, 'C08');
        assert.equal(required(state.challengeRun.items[1], 'challenge C05').done, true, 'C05');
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
