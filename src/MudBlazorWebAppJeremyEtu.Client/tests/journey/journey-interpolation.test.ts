import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    blendPose,
    captureBeforeStep,
    createInterpolation,
    restorePose,
    MAX_STEP_JUMP,
} from '../../Scripts/shared/Interpolation.ts';
import { required } from '../../Scripts/shared/required.ts';

const pose = (x: number, y: number, rotation: number) => ({ x, y, rotation });

void test('the pose is blended between the last two steps and restored exactly', () => {
    const interpolation = createInterpolation();
    const rider = pose(10, 2, 0.1);
    captureBeforeStep(interpolation, rider);
    Object.assign(rider, pose(10.2, 2.4, 0.3));
    assert.equal(blendPose(interpolation, rider, 0.5), true);
    assert.deepEqual(rider, pose(10.1, 2.2, 0.2));
    restorePose(interpolation, rider);
    assert.deepEqual(rider, pose(10.2, 2.4, 0.3));
});

void test('alpha 0, NaN and values above 1 never extrapolate', () => {
    const interpolation = createInterpolation();
    const rider = pose(0, 0, 0);
    captureBeforeStep(interpolation, rider);
    Object.assign(rider, pose(1, 1, 1));
    assert.equal(blendPose(interpolation, rider, 0), false);
    assert.equal(blendPose(interpolation, rider, Number.NaN), false);
    assert.deepEqual(rider, pose(1, 1, 1));
    assert.equal(blendPose(interpolation, rider, 5), true);
    assert.deepEqual(rider, pose(1, 1, 1));
    restorePose(interpolation, rider);
});

void test('teleports are shown as is instead of sweeping across the gap', () => {
    for (const jump of [
        pose(MAX_STEP_JUMP.x + 0.1, 0, 0),
        pose(0, MAX_STEP_JUMP.y + 0.1, 0),
        pose(0, 0, MAX_STEP_JUMP.rotation + 0.1),
    ]) {
        const interpolation = createInterpolation();
        const rider = pose(0, 0, 0);
        captureBeforeStep(interpolation, rider);
        Object.assign(rider, jump);
        assert.equal(blendPose(interpolation, rider, 0.5), false);
        assert.deepEqual(rider, jump);
        restorePose(interpolation, rider);
        assert.deepEqual(rider, jump);
    }
});

void test('a pose written during the render phase is not overwritten by the restore', () => {
    const interpolation = createInterpolation();
    const rider = pose(5, 0, 0);
    captureBeforeStep(interpolation, rider);
    rider.x = 5.1;
    blendPose(interpolation, rider, 0.5);
    Object.assign(rider, pose(2, 0, 0));
    restorePose(interpolation, rider);
    assert.deepEqual(rider, pose(2, 0, 0));
});

void test('the interpolation is a no-op for the simulation: steps see the restored pose', () => {
    const interpolation = createInterpolation();
    const rider = pose(0, 0, 0);
    const trail: number[] = [];
    for (let frame = 0; frame < 10; frame++) {
        captureBeforeStep(interpolation, rider);
        rider.x += 0.1;
        const alpha = (frame % 3) / 3;
        blendPose(interpolation, rider, alpha);
        trail.push(rider.x);
        restorePose(interpolation, rider);
    }
    assert.ok(Math.abs(rider.x - 1) < 1e-9);
    assert.ok(trail.every((x, index) => index === 0 || x >= required(trail[index - 1], 'trail[index - 1]') - 0.1));
});

void test('bodies without a rotation are interpolated on x and y only', () => {
    const interpolation = createInterpolation();
    const hero: { x: number; y: number; rotation?: number } = { x: 0, y: 0 };
    captureBeforeStep(interpolation, hero);
    hero.x = 0.4;
    assert.equal(blendPose(interpolation, hero, 0.25), true);
    assert.deepEqual(hero, { x: 0.1, y: 0 });
    restorePose(interpolation, hero);
    assert.deepEqual(hero, { x: 0.4, y: 0 });
});
