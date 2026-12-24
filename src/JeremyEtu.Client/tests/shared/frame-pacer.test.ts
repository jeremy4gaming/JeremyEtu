import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFramePacer, paceFrame } from '../../Scripts/shared/frame-pacer.ts';
import { required } from '../../Scripts/shared/required.ts';

const jittered = (interval: number, count: number, amplitude: number, seed = 7) => {
    let state = seed;
    const random = () => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
    return Array.from({ length: count }, () => interval + (random() * 2 - 1) * amplitude);
};

void test('jittery vsync deltas are snapped to one steady interval', () => {
    const pacer = createFramePacer();
    const paced = jittered(1 / 120, 400, 0.001).map((delta) => paceFrame(pacer, delta));
    const settled = paced.slice(60);
    assert.ok(
        settled.every((delta) => Math.abs(delta - 1 / 120) < 1e-9),
        'every settled delta equals the display interval'
    );
});

void test('a fixed-step accumulator runs exactly one step per frame once the pacer has settled', () => {
    const pacer = createFramePacer();
    let accumulator = 0;
    const step = 1 / 120,
        counts: [number, number, number, number] = [0, 0, 0, 0];
    for (const [index, raw] of jittered(1 / 120, 1200, 0.001).entries()) {
        accumulator += paceFrame(pacer, raw);
        let steps = 0;
        while (accumulator >= step - 1e-9) {
            accumulator -= step;
            steps++;
        }
        if (index > 100) {
            const bucket = Math.min(steps, 3);
            counts[bucket] = required(counts[bucket], 'counts[bucket]') + 1;
        }
    }
    assert.ok(counts[1] >= 1090, `one step per frame expected, got ${counts.join(',')}`);
    assert.ok(counts[2] + counts[3] <= 2);
});

void test('the same holds on a 144 Hz display against the 120 Hz simulation: steps alternate evenly, not erratically', () => {
    const pacer = createFramePacer();
    const raw = jittered(1 / 144, 1440, 0.0009);
    const paced = raw.map((delta) => paceFrame(pacer, delta));
    const mean = paced.slice(100).reduce((a, b) => a + b, 0) / (paced.length - 100);
    assert.ok(Math.abs(mean - 1 / 144) < 2e-5);
});

void test('real stalls are not hidden: a dropped frame keeps its length', () => {
    const pacer = createFramePacer();
    for (const delta of jittered(1 / 120, 100, 0.0006)) paceFrame(pacer, delta);
    const interval = paceFrame(pacer, 1 / 120);
    const stalled = paceFrame(pacer, 2.45 / 120);
    assert.ok(Math.abs(stalled - 2.45 / 120) < 1e-9, 'an off-grid delta passes through');
    assert.ok(Math.abs(paceFrame(pacer, 2 / 120) - 2 * interval) < 1e-4, 'a clean double frame stays a double frame');
});

void test('long gaps reset the learned interval and invalid input yields zero', () => {
    const pacer = createFramePacer();
    for (const delta of jittered(1 / 120, 60, 0.0005)) paceFrame(pacer, delta);
    assert.equal(paceFrame(pacer, 1.5), 1.5);
    assert.equal(pacer.interval, 0);
    assert.equal(paceFrame(pacer, 0), 0);
    assert.equal(paceFrame(pacer, Number.NaN), 0);
    assert.equal(paceFrame(pacer, -1), 0);
});
