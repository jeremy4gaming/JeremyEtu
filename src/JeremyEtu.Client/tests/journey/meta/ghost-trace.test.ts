import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
    GHOST_INTERVAL,
    GHOST_MAX_SAMPLES,
    createTrace,
    decodeGhost,
    encodeGhost,
    ghostPoseAt,
    loadGhost,
    recordPose,
    saveGhost,
    type GhostTrace,
} from '../../../Scripts/journey/meta/ghost-trace.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { memoryStorage } from '../support/memory-storage.ts';
import { CANYON, DUNES } from './helpers.ts';
import { TURN } from '../../../Scripts/shared/math.ts';

/** A rider seen sixty times a second, who goes straight on, waves, and spins. */
function traceOf(seconds: number, speed = 30) {
    const trace = createTrace();
    for (let t = 0; t <= seconds; t += 1 / 60) recordPose(trace, t, 2 + speed * t, Math.sin(t) * 6, t * 3);
    return trace;
}
const copyOf = (trace: GhostTrace) => required(decodeGhost(encodeGhost(trace, 1234, 1800)), 'ghost');
const sample = (values: Float32Array, index: number) => required(values[index], `sample ${index}`);

void describe('Trace of a ghost', () => {
    void test('ten poses a second, read back to the hundredth', () => {
        const trace = traceOf(60);
        assert.ok(trace.count >= 600 && trace.count <= 601, `${trace.count}`);
        const ghost = copyOf(trace);
        assert.deepEqual([ghost.seed, ghost.distance, ghost.count, ghost.interval], [1234, 1800, trace.count, 0.1]);
        for (let index = 0; index < ghost.count; index++) {
            assert.ok(Math.abs(sample(ghost.x, index) - sample(trace.x, index)) < 0.011, `x ${index}`);
            assert.ok(Math.abs(sample(ghost.y, index) - sample(trace.y, index)) < 0.006, `y ${index}`);
            const angle = sample(ghost.angle, index) - sample(trace.angle, index);
            assert.ok(Math.abs(angle - TURN * Math.round(angle / TURN)) <= TURN / 256, `angle ${index}`);
        }
    });

    void test('between two poses it goes on in a straight line, and turns the short way round', () => {
        const trace = createTrace();
        recordPose(trace, 0, 0, 0, TURN - 0.1);
        recordPose(trace, 0.1, 10, 4, 0.1);
        const { x, y, angle } = required(ghostPoseAt(trace, 0.05), 'pose');
        assert.ok(Math.abs(x - 5) < 1e-6 && Math.abs(y - 2) < 1e-6);
        assert.ok(Math.abs(angle - TURN) < 1e-6, `${angle}`);
        assert.equal(ghostPoseAt(trace, 0.1), null, 'its end');
        assert.equal(ghostPoseAt(createTrace(), 0), null);
    });

    void test('a long run keeps one pose in two, as many times as it takes', () => {
        assert.equal(traceOf(GHOST_MAX_SAMPLES * GHOST_INTERVAL - 1).interval, GHOST_INTERVAL);
        const long = traceOf(40 * 60, 45);
        assert.deepEqual([long.interval, long.count <= GHOST_MAX_SAMPLES], [0.4, true]);
        assert.ok(encodeGhost(long, 1, 108_000).length < 61_000);
        const { x } = required(ghostPoseAt(copyOf(long), 30 * 60), 'pose');
        assert.ok(Math.abs(x - (2 + 45 * 1800)) < 5, `${x}`);
    });

    void test('one for each landscape, and none that cannot be read', () => {
        const storage = memoryStorage();
        assert.equal(saveGhost(storage, DUNES, encodeGhost(traceOf(5), 9, 150)), true);
        assert.equal(loadGhost(storage, DUNES)?.seed, 9);
        assert.equal(loadGhost(storage, CANYON), null);
        for (const text of ['', '{', 'null', '{"v":1}', '{"v":2,"d":""}', '{"v":1,"x0":0,"dt":0.1,"d":"###"}'])
            assert.equal(decodeGhost(text), null, text);
        const full = {
            ...storage,
            setItem() {
                throw new Error('QuotaExceededError');
            },
        };
        assert.equal(saveGhost(full, DUNES, '{}'), false);
    });
});
