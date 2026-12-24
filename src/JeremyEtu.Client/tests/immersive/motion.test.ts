import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookTarget, nextPlayerRotation, smoothCameraAxis, viewSize } from '../../Scripts/immersive/motion.ts';

void test('every screen shows the same stretch of the course, and a phone enough of it', () => {
    const desktop = viewSize(1920, 1080);
    const laptop = viewSize(1280, 720);
    assert.deepEqual(desktop, laptop);
    for (const [width, height] of [
        [1920, 1080],
        [3440, 1440],
        [1024, 768],
        [844, 390],
        [390, 844],
        [320, 658],
    ] as const) {
        const view = viewSize(width, height);
        assert.ok(Math.abs(view.width / view.height - width / height) < 1e-9);
        assert.ok(view.width >= 11 - 1e-9 && view.height >= 12 - 1e-9);
        const look = lookTarget({ x: 0, y: 1.6, gravityDirection: 1 }, view);
        const fromLeft = view.width / 2 - look.x;
        assert.ok(fromLeft > 1.2, 'the cube is entirely on screen');
        const seconds = (look.x + view.width / 2) / 8.5;
        assert.ok(seconds >= 1, `${width}x${height}: ${seconds} s ahead`);
    }
});

void test('the view follows a part of the jumps and leaves the ground low', () => {
    const view = viewSize(1920, 1080);
    const running = lookTarget({ x: 0, y: 1.6, gravityDirection: 1 }, view);
    const jumping = lookTarget({ x: 0, y: 4.6, gravityDirection: 1 }, view);
    assert.ok(running.y > 1.6);
    assert.ok(jumping.y > running.y && jumping.y - running.y < 3);
});

void test('camera smoothing moves toward the target without overshooting', () => {
    const next = smoothCameraAxis(0, 10, 0.016);
    assert.ok(next > 0 && next < 10);
});

void test('the cube rolls forward in the air and lands on its feet', () => {
    assert.ok(nextPlayerRotation(0, false, 0.1) < 0);
    assert.equal(nextPlayerRotation(-Math.PI * 2 - 0.001, true, 1), -Math.PI * 2);
});
