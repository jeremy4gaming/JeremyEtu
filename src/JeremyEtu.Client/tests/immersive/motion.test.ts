import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPhysics } from '../../Scripts/immersive/gameplay.ts';
import { between, follow, nextRotation, poseOf, viewSize } from '../../Scripts/immersive/motion.ts';
import type { Look, Pose } from '../../Scripts/immersive/motion.ts';
import { TURN } from '../../Scripts/shared/math.ts';

const cube = (changes: Partial<Pose> = {}): Pose => ({ ...poseOf(createPhysics(), 0), ...changes });
const view = viewSize(1920, 1080);

void test('every screen shows the same stretch of the course, and a phone enough of it', () => {
    assert.deepEqual(view, viewSize(1280, 720));
    for (const [width, height] of [
        [1920, 1080],
        [3440, 1440],
        [1024, 768],
        [844, 390],
        [390, 844],
        [320, 658],
    ] as const) {
        const size = viewSize(width, height);
        assert.ok(Math.abs(size.width / size.height - width / height) < 1e-9);
        const look = follow(null, cube(), size, 0);
        assert.ok(size.width / 2 - look.x > 1.2, 'the cube is entirely on screen');
        // At the fastest: eight units per beat, on the fastest song.
        const seconds = (look.x + size.width / 2) / ((8 * 174) / 60);
        assert.ok(seconds >= 0.5, `${width}x${height}: ${seconds} s ahead`);
    }
});

void test('the camera waits for the landing of a cube, and follows what flies', () => {
    const settle = (look: Look | null, pose: Pose) => {
        let settled = look ?? follow(null, pose, view, 0);
        for (let image = 0; image < 120; image += 1) settled = follow(settled, pose, view, 1 / 60);
        return settled;
    };
    const running = settle(null, cube());
    assert.ok(running.y > 0.5, 'the ground is low on the screen');
    const jumping = settle(running, cube({ y: 2.5, grounded: false }));
    assert.ok(Math.abs(jumping.y - running.y) < 1e-6);
    assert.ok(settle(running, cube({ y: 3.5 })).y > running.y + 2, 'on a step');
    const flying = settle(running, cube({ y: 6, mode: 'Ship', grounded: false }));
    assert.ok(Math.abs(flying.y - 6) < 0.1);
    const flipped = settle(running, cube({ y: 6, gravityDirection: -1 }));
    assert.ok(flipped.y < 6 && flipped.tilt < 0, 'a ceiling is high on the screen, and seen from below');
});

void test('whatever happens, the runner stays on the screen', () => {
    let look = follow(null, cube(), view, 0);
    for (let y = 0.5; y < 20; y += 0.5) {
        look = follow(look, cube({ y, grounded: false }), view, 1 / 60);
        assert.ok(Math.abs(look.y - y) < view.height / 2 - 1);
    }
});

void test('a cube makes a whole turn in a jump and lands on its feet, a dart points where it goes', () => {
    const physics = { ...createPhysics(), grounded: false };
    let rotation = 0;
    for (let step = 0; step < 60; step += 1) rotation = nextRotation(rotation, physics, 1 / 60);
    assert.ok(Math.abs(rotation + TURN) < 1e-9);
    assert.equal(nextRotation(rotation + 0.001, createPhysics(), 1), -TURN);
    const dart = { ...physics, mode: 'Dart' as const, velocityY: physics.speed };
    assert.ok(Math.abs(nextRotation(0, dart, 1) - Math.PI / 4) < 1e-9);
});

void test('a screen shows what lies between two steps, and the run-up before the first one', () => {
    const [from, to] = [cube(), cube({ x: 1, y: 2.5 })];
    const middle = between(from, to, 0.5);
    assert.deepEqual([middle.x, middle.y], [0.5, 1.5]);
    const before = between(from, from, -15);
    assert.ok(Math.abs(before.x + 1) < 1e-9);
});
