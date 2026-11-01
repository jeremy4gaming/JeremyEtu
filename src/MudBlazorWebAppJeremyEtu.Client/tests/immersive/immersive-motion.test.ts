import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameraTarget, nextPlayerRotation, smoothCameraAxis } from '../../Scripts/immersive/motion.ts';

void test('the camera leads the player and follows gravity direction', () => {
    const viewport = { playerLead: 4, verticalBias: 1 };
    assert.deepEqual(cameraTarget({ x: 10, y: 2, gravityDirection: 1 }, viewport), { x: 14, y: 2 + 5.8 });
    assert.deepEqual(cameraTarget({ x: 10, y: 2, gravityDirection: -1 }, viewport), { x: 14, y: 2 - 5.8 });
});

void test('camera smoothing moves toward the target without overshooting', () => {
    const next = smoothCameraAxis(0, 10, 0.016);
    assert.ok(next > 0 && next < 10);
});

void test('rotation stops when the run is not active or the player is dead', () => {
    assert.equal(nextPlayerRotation(1.3, { runStarted: false, alive: true, grounded: true }, 0.016), 0);
    assert.equal(nextPlayerRotation(1.3, { runStarted: true, alive: false, grounded: false }, 0.016), 0);
});

void test('airborne rotation accumulates and grounded rotation snaps to quarter turns', () => {
    assert.ok(nextPlayerRotation(0, { runStarted: true, alive: true, grounded: false }, 0.1) > 0);
    const snapped = nextPlayerRotation(Math.PI / 2 + 0.001, { runStarted: true, alive: true, grounded: true }, 1);
    assert.equal(snapped, Math.PI / 2);
});
