// What the game asks for can be done: robots ride the real simulation, on the terrain of a seed.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { actFeatures, type Thermal } from '../../../Scripts/journey/features.ts';
import { achievementById, missionById } from '../../../Scripts/journey/meta/catalog.ts';
import { drawChallenges } from '../../../Scripts/journey/meta/challenges.ts';
import { applyEvent, beginRun } from '../../../Scripts/journey/meta/progression.ts';
import { challengeRows } from '../../../Scripts/journey/runtime/hud/views.ts';
import { terrainHeight } from '../../../Scripts/journey/runtime/track.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { DT, IDS, Sim, makeRun, ride, type BotState } from '../bots/bots.ts';
import { assertStepOrder, only } from '../support/events.ts';
import { presented } from '../support/stub-modules.ts';
import { challengesOf } from './challenge-helpers.ts';
import { CANYON, DUNES, OASIS, RUINS, end, giveMissions, playerAt } from './helpers.ts';
import { TURN } from '../../../Scripts/shared/math.ts';
const { jump } = await import('../../../Scripts/journey/runtime/simulation/launch.ts');

const press = (state: BotState) => {
    state.pressed = true;
    state.inputOwner = 'Space';
};

/** A run without the storm, with the rider in place. */
function placed(levelId: string, x: number, movement: Partial<BotState>) {
    const state = makeRun(levelId, 5);
    state.storm.enabled = false;
    state.obstacleCursor = Infinity;
    return Object.assign(state, { x, y: terrainHeight(state, x) + 0.45, ...movement });
}

void describe('The challenges of a run', () => {
    void test('the seed of the run draws them; neither the Voyage nor Zen has any', () => {
        const state = makeRun(DUNES, 11);
        for (const seed of [987654, 11]) {
            state.runSeed = seed;
            Sim.resetPlayer(state);
            const drawn = drawChallenges(seed, { level: 1, difficulty: 1 });
            assert.deepEqual(
                challengeRows(state).map(({ label }) => label),
                drawn.map(({ label }) => label)
            );
        }
        for (const mode of ['voyage', 'zen'] as const) assert.equal(makeRun(DUNES, 11, mode).challenges, null);
    });

    void test('each gives its bonus when it is completed, and the three together another', () => {
        const state = makeRun(DUNES, 2026);
        state.challenges = challengesOf('C23', 'C40', 'C44');
        presented.notices.length = 0;
        ride(state, 'crest', 200);
        assert.equal(state.storm.caught, false);
        assert.deepEqual(
            only(state.recorded, 'challenge:complete')
                .map(({ challengeId }) => challengeId)
                .sort(),
            ['C23', 'C40', 'C44']
        );
        const banked = only(state.recorded, 'combo:bank').reduce((sum, { points }) => sum + points, 0);
        assert.ok(state.score >= banked + 3 * 400 + 600);
        assert.equal(presented.notices.filter((notice) => notice.includes('TOUS LES DÉFIS')).length, 1);
        assertStepOrder(state.recorded);
    });

    void test('a back flip with a grab on the way up, in a single jump', () => {
        const state = placed(DUNES, 180, { vy: 16, grounded: false, speed: 12 });
        state.y += 0.5;
        state.challenges = challengesOf('C08', 'C05', 'C12');
        const until = (done: () => boolean) => {
            for (let i = 0; i < 600 && !done(); i++) Sim.step(state, DT);
            assert.ok(done());
        };
        until(() => state.airTime > 0.3);
        press(state);
        until(() => state.holdTime > 0.06);
        Sim.release(state, 'Space');
        until(() => state.vy < -0.5 && state.grabPose <= 0);
        press(state);
        until(() => state.airRotation >= TURN - 0.3);
        Sim.release(state, 'Space');
        until(() => state.grounded);
        assert.deepEqual(
            only(state.recorded, 'trick').map(({ kind, direction }) => [kind, direction]),
            [
                ['flip', 'back'],
                ['grab', null],
            ]
        );
        assert.deepEqual(
            state.challenges.map(({ done }) => done),
            [true, true, false]
        );
    });
});

void describe('The missions and the achievements', () => {
    /** The first moment of the run at this speed. */
    const reaches = (state: BotState, target: number) =>
        only(state.recorded, 'speed:peak').some(({ speed }) => speed >= target);

    void test('the first speed is the one of a rider who dives, in every landscape and in both modes', () => {
        const { target } = missionById('M06').goal;
        for (const id of IDS)
            for (const mode of ['libre', 'voyage'] as const) {
                const [idle, diving] = (['passive', 'hold'] as const).map((policy) => {
                    const state = makeRun(id, 5, mode);
                    ride(state, policy, 60, { stopOnCatch: true });
                    return state;
                });
                assert.ok(idle && !reaches(idle, target), `${id}, ${mode}: without pressing`);
                assert.ok(diving && reaches(diving, target), `${id}, ${mode}: diving`);
            }
    });

    /** Seconds under the wing, opened in the column after a small jump just before it. */
    function glideOver(levelId: string, thermal: Thermal) {
        const state = placed(levelId, thermal.x0 - 4, { speed: 9 });
        jump(state);
        for (let i = 0; i < 20 / DT; i++) {
            if (!state.pressed && state.x >= thermal.x0) press(state);
            Sim.step(state, DT);
            const [glide] = only(state.recorded, 'glide:end');
            if (glide) return glide.seconds;
        }
        return 0;
    }

    void test('stones long enough to slide, and glides long enough to add up', () => {
        const glides: number[] = [];
        let long = 0;
        for (const id of IDS) {
            const { level } = makeRun(id, 5);
            const acts = Array.from({ length: 14 }, (_, act) => actFeatures(required(level, id), act + 1));
            if (acts.some(({ rails }) => rails.some(({ length }) => length > 22))) long++;
            for (const thermal of acts.flatMap(({ thermals }) => thermals)) glides.push(glideOver(id, thermal));
        }
        assert.equal(achievementById('A17').text, 'Glisser 20 m sans quitter la pierre.');
        assert.ok(long >= 4, `in ${long} landscapes`);

        glides.sort((a, b) => a - b);
        const usual = required(glides[Math.floor(glides.length / 2)], 'median');
        const { target } = missionById('M17').goal;
        assert.ok(usual < target && 2 * usual > target, `two glides of ${usual} s for ${target} s`);
        assert.equal(achievementById('A18').text, 'Planer 8 s d’un seul souffle.');
        const longest = required(glides.at(-1), 'longest');
        assert.ok(longest >= 8 && longest < 12, `${longest} s: a feat, within reach`);
    });

    void test('an expert completes the hardest ones, and turns twice in every landscape', () => {
        const wanted = ['M31', 'M32', 'M33', 'M34', 'M35', 'M36', 'M37', 'M38', 'M40', 'M41'];
        const done: string[] = [];
        for (const [levelId, seed] of [
            [DUNES, 2026],
            [OASIS, 7],
            [CANYON, 11],
            [RUINS, 3],
        ] as const) {
            const model = playerAt(15, { everywhere: true });
            giveMissions(model, ...wanted);
            const state = makeRun(levelId, seed);
            state.events.listen((event) => applyEvent(model, event));
            beginRun(model, 'libre', levelId);
            ride(state, 'tricks', 15 * 60, { stopOnCatch: true });
            assert.ok(
                only(state.recorded, 'trick').some(({ kind, turns }) => kind === 'flip' && turns >= 2),
                levelId
            );
            end(model, { seconds: state.runSeconds, distance: state.x });
            done.push(...model.save.missions.done, ...model.save.achievements);
        }
        const never = [...wanted, 'A21', 'A22', 'A23', 'A24', 'A25', 'A27'].filter((id) => !done.includes(id));
        assert.deepEqual(never, []);
    });
});
