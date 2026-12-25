import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, createClock, createStopwatch, stepAt, timeOf } from '../../Scripts/immersive/clock.ts';

void test('every screen plays the same steps in the same time', () => {
    for (const hertz of [30, 60, 75, 144, 240]) {
        const clock = createClock(120);
        const played: number[] = [];
        for (let image = 0; image < hertz; image += 1) advance(clock, 1 / hertz, (step) => played.push(step) > 0);
        // 120 beats per minute, 60 steps per beat.
        assert.ok(Math.abs(played.length - 120) <= 1, `${hertz} Hz: ${played.length} steps in a second`);
        assert.ok(played.every((step, index) => step === index));
        assert.ok(Math.abs(timeOf(clock) - 1) < 1e-9);
    }
});

void test('a run that has not started owes no step, and one that ends plays no other', () => {
    const clock = createClock(120, 0, 0.25);
    advance(clock, 0.2, () => assert.fail('the run has not started'));
    assert.ok(Math.abs(timeOf(clock) + 0.05) < 1e-9);
    let played = 0;
    advance(clock, 0.1, () => (played += 1) < 3);
    assert.equal(played, 3);
});

void test('a press between two images falls on its own step', () => {
    const clock = createClock(120, 1000);
    assert.equal(stepAt(clock, 1000), 0);
    assert.equal(stepAt(clock, 1021), 2);
    advance(clock, 0.05, () => true);
    clock.shownAt = 1050;
    assert.equal(stepAt(clock, 1050), 6);
    assert.equal(stepAt(clock, 1040), 6, 'never in the past');
    assert.equal(stepAt(clock, 9000), stepAt(clock, 1150), 'a page that was frozen does not jump ahead');
});

void test('the time of the images never drifts from the one of the song', () => {
    const lengthOf = createStopwatch();
    let [real, shown] = [0, 0];
    for (let image = 0; image < 3600; image += 1) {
        const elapsed = 1 / 60 + (image % 7 === 0 ? 0.004 : -0.0005);
        real += elapsed;
        shown += lengthOf(elapsed);
        assert.ok(Math.abs(real - shown) < 0.03, `${real - shown} s at image ${image}`);
    }
});
