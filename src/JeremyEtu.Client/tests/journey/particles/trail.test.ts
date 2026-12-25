import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene } from 'three/webgpu';
import { createTrailPool } from '../../../Scripts/journey/particles/trail.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { instancesOf } from '../support/instances.ts';

const STEP = 1 / 120;
const newTrail = () => createTrailPool(new Scene(), '#ffe1a0');
const near = (value: number, expected: number, precision = 1e-6) =>
    assert.ok(Math.abs(value - expected) < precision, `${value} instead of ${expected}`);

void test('a fleck is born every seven steps, rises, shrinks, and goes after half a second', () => {
    const trail = newTrail();
    const births: number[] = [];
    let most = 0;
    for (let step = 1; step <= 120; step++) {
        // The ground is only asked for at a birth.
        trail.update(STEP, 10, () => births.push(step) && 3);
        most = Math.max(most, trail.mesh.count);
        if (step === 7 || step === 59) {
            const { position, scale } = required(instancesOf(trail.mesh)[0], 'oldest');
            const age = (step - 6) * STEP;
            near(position.x, 9.2);
            near(position.y, 3.18 + age * 0.8);
            near(position.z, -0.5);
            near(scale.x, Math.max(0.12, (0.5 - age) * 1.2));
        }
    }
    assert.deepEqual([births.length, ...births.slice(0, 4)], [17, 7, 14, 21, 28]);
    assert.equal(most, 9);
});

void test('the flecks stay where they were born, however long the frames and however far the rider', () => {
    const trail = newTrail();
    const hill = (x: number) => Math.sin(x * 0.37) * 2;
    const born: { x: number; y: number; at: number }[] = [];
    const frames = [1 / 60, 1 / 144, 0.033, 0.004, 0.05, STEP, 0.07];
    let x = 100_000,
        time = 0;
    for (let frame = 0; frame < 3000; frame++) {
        const delta = required(frames[frame % frames.length], 'delta');
        x += delta * 20;
        const at = time;
        trail.update(delta, x, () => born.push({ x: x - 0.8, y: hill(x) + 0.18, at }) && hill(x));
        time += delta;
        const alive = born.filter((fleck) => time - fleck.at < 0.5 - 1e-9);
        const shown = instancesOf(trail.mesh);
        assert.equal(shown.length, alive.length, `frame ${frame}`);
        for (const [index, { position }] of shown.entries()) {
            const fleck = required(alive[index], 'fleck');
            near(position.x, fleck.x, 1e-5);
            near(position.y, fleck.y + (time - fleck.at) * 0.8, 1e-5);
        }
    }
});

void test('a new run starts without the trail of the last one', () => {
    const trail = newTrail();
    for (let step = 0; step < 30; step++) trail.update(STEP, step, 0);
    assert.ok(trail.mesh.visible && trail.mesh.count > 0);
    trail.clear();
    assert.ok(!trail.mesh.visible && trail.mesh.count === 0);
});
