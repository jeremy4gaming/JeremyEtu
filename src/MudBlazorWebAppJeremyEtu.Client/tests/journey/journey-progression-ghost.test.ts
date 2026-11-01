// Horizons 3.0 Flow V4 — ghost trace: codec round trip and size cap, storage per level, and the MetaBridge
// ghost lifecycle and plan.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import type { GhostRecorder } from '../../Scripts/journey/meta/GhostTrace.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { MetaBridgeOptions } from '../../Scripts/journey/runtime/MetaBridge.ts';
import { CANYON, DUNES, TAU, decoded, encoded, now, sample, withRecords } from './journey-progression-helpers.ts';

const S = await import('../../Scripts/journey/meta/Save.ts');
const G = await import('../../Scripts/journey/meta/GhostTrace.ts');
const { createEventBus } = await import('../../Scripts/journey/meta/Events.ts');
const { createMetaBridge } = await import('../../Scripts/journey/runtime/MetaBridge.ts');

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
