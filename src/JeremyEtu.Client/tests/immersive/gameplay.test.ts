import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEP, createPhysics, jump, playRun, stepRun } from '../../Scripts/immersive/gameplay.ts';
import type { ObjectData, RaceObject } from '../../Scripts/immersive/gameplay.ts';
import { createJumpInput, jumped, press, release, wantsJump } from '../../Scripts/immersive/input.ts';
import { computeBounds } from '../../Scripts/immersive/bounds.ts';

type Box = [x: number, y: number, width: number, height: number];

const object = (data: ObjectData, [x, y, width, height]: Box): RaceObject => ({
    data,
    bounds: computeBounds({ ...data, x, y, width, height }),
});
const block = (...box: Box) => object({ type: 'Block' }, box);

const ground = block(-10, -1, 200, 2);

function runner(...objects: RaceObject[]) {
    const physics = createPhysics();
    const touched: string[] = [];
    const run = (steps: number) => {
        for (let step = 0; step < steps; step += 1) {
            if (!stepRun(physics, [ground, ...objects], ({ data }) => touched.push(data.type))) return false;
        }
        return true;
    };
    return { physics, run, touched };
}

void test('the head stops a jump under a platform: no jump back or forward', () => {
    const { physics, run } = runner(block(0, 3.2, 20, 0.7));
    run(1);
    assert.ok(jump(physics));
    let previous = physics.x;
    for (let step = 0; step < 80; step += 1) {
        assert.ok(run(1));
        const moved = physics.x - previous;
        assert.ok(Math.abs(moved - 8.5 * STEP) < 1e-6, `moved ${moved}`);
        previous = physics.x;
    }
    assert.ok(physics.grounded);
});

void test('clipping the edge of a platform lands on it, hitting its side is fatal', () => {
    const top = 1.25;
    const clipped = runner(block(3, 0, 5, top));
    assert.ok(clipped.run(100));
    assert.ok(Math.abs(clipped.physics.y - top - 0.6) < 0.01);
    assert.equal(runner(block(3, 0, 5, 2)).run(100), false);
});

void test('a jump is only possible from the ground, once', () => {
    const { physics, run } = runner();
    assert.ok(jump(physics));
    assert.equal(jump(physics), false);
    run(160);
    assert.ok(physics.grounded);
    assert.ok(jump(physics));
});

void test('portals change speed, size or gravity, and each object works once', () => {
    const { physics, run, touched } = runner(
        object({ type: 'SpeedPortal', value: 11.2 }, [2, 1, 1.5, 3]),
        object({ type: 'SizePortal', value: 0.7 }, [6, 1, 1.5, 3]),
        object({ type: 'Coin' }, [9, 1, 0.8, 0.8]),
        object({ type: 'GravityPortal' }, [14, 1, 1.5, 3])
    );
    run(120);
    assert.equal(physics.speed, 11.2);
    assert.equal(physics.size, 0.7);
    assert.equal(physics.gravityDirection, 1);
    run(60);
    assert.equal(physics.gravityDirection, -1);
    assert.deepEqual(touched, ['SpeedPortal', 'SizePortal', 'Coin', 'GravityPortal']);
});

void test('a cube that falls in a pit or flies away is out', () => {
    const physics = createPhysics();
    physics.x = 500;
    let steps = 0;
    while (stepRun(physics, [ground])) steps += 1;
    assert.ok(steps < 2 / STEP);
});

void test('a run is told by its jumps alone', () => {
    const course = { objects: [ground, object({ type: 'Spike' }, [20, 1, 1.2, 1.2])], length: 60 };
    const crash = playRun(course, []);
    assert.equal(crash.finished, false);
    const seen: number[] = [];
    const run = playRun(course, [250], ({ x }) => seen.push(x));
    assert.ok(run.finished);
    assert.equal(seen.length, run.steps + 1);
    assert.deepEqual(playRun(course, [250]).physics, run.physics);
});

void test('a press a little too early waits for the landing, a held one jumps again and again', () => {
    const input = createJumpInput();
    assert.equal(wantsJump(input, 0), false);
    press(input, 100);
    assert.equal(wantsJump(input, 99), false, 'the press comes between two images, on its own step');
    release(input, 102);
    assert.ok(wantsJump(input, 100 + 0.09 / STEP));
    assert.equal(wantsJump(input, 100 + 0.12 / STEP), false);
    press(input, 200);
    jumped(input);
    assert.ok(wantsJump(input, 900), 'still held');
    release(input, 901);
    assert.ok(wantsJump(input, 900));
    assert.equal(wantsJump(input, 901), false, 'one press, one jump');
});
