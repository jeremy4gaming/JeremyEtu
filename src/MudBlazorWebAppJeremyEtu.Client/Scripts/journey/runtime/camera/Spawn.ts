import * as THREE from 'three/webgpu';
import { course } from '../Track.ts';
import { SPEED_FILTER } from './Tuning.ts';
import { cameraOf, frameState, stageOf } from './Frame.ts';
import { profileFor, viewBounds } from './Layout.ts';
import { forkLook, leadFraction, lookAheadViewHeight } from './Framing.ts';
import { applyViewHeight, cameraYFor, clampCameraY, setPose, updateRiderScreen } from './Pose.ts';
import type { CameraFrame, CameraState } from './Types.ts';

function resetDynamics(state: CameraState, frame: CameraFrame) {
    frame.speed = frame.speedHold = Math.max(0, state.speed ?? 0);
    frame.flow = 0;
    frame.storm = 0;
    frame.shake = 0;
    frame.punch = 0;
    frame.lastChance = false;
    frame.kick = 0;
    frame.kickV = 0;
    frame.respawnT = 1;
    frame.caughtTime = 0;
    frame.wasGrounded = true;
    frame.airVy = 0;
    frame.airTime = 0;
    frame.lastX = state.x;
    frame.falls = state.chasmFalls ?? 0;
    frame.landing.valid = false;
}

// Idle framing after a level is loaded (before Start).
export function frameLevelPreview(state: CameraState) {
    const frame = frameState(state);
    frame.look = 0;
    resetDynamics(state, frame);
    applyViewHeight(state, frame, cameraOf(state).top - cameraOf(state).bottom);
    frame.targetHeight = frame.viewHeight;
    setPose(state, 9, 7);
}

export function snapCameraToSpawn(state: CameraState) {
    const profile = profileFor(state);
    const frame = frameState(state);
    const camera = cameraOf(state);
    frame.look = forkLook(state.x, course(state));
    resetDynamics(state, frame);
    const frustumHeight = camera.top - camera.bottom;
    const aspect = (camera.right - camera.left) / Math.max(frustumHeight, 1e-6);
    const bounds = viewBounds(frame.layout, frustumHeight, stageOf(state).clientHeight, frame.bounds);
    const lookSpeed = frame.speedHold + SPEED_FILTER.hysteresis;
    const fraction = leadFraction(profile, frame, lookSpeed, aspect, bounds.max);
    const height = THREE.MathUtils.clamp(lookAheadViewHeight(lookSpeed, fraction, aspect), bounds.base, bounds.max);
    applyViewHeight(state, frame, height);
    frame.targetHeight = height;
    const width = height * aspect;
    setPose(
        state,
        state.x + (0.5 - fraction) * width,
        clampCameraY(state, state.y, cameraYFor(state, state.y, profile.y), profile.band)
    );
    updateRiderScreen(state);
}
