import * as THREE from 'three/webgpu';
import { required } from '../../../shared/required.ts';
import { PITCH_COS, PITCH_SHIFT } from './Tuning.ts';
import { cameraOf, frameState } from './Frame.ts';
import type { CameraFrame, CameraState } from './Types.ts';

export function createCamera() {
    const camera = new THREE.OrthographicCamera(-12, 12, 8, -8, 0.1, 180);
    camera.position.set(8, 7, 32);
    camera.lookAt(8, 4, -8);
    return camera;
}

// Camera y that puts a rider at world height `y` at `fraction` of the viewport
// height from the top (accounts for the pitch and the orthographic zoom).
export function cameraYFor(state: CameraState, y: number, fraction: number) {
    const height = (cameraOf(state).top - cameraOf(state).bottom) / (cameraOf(state).zoom || 1);
    return y + (PITCH_SHIFT - (0.5 - fraction) * height) / PITCH_COS;
}

// Viewport fraction from the top of world height `y` for the current pose
// (inverse of cameraYFor; > 1 is under the bottom edge). Pure.
export function screenFractionY(state: CameraState, y: number) {
    const height = (cameraOf(state).top - cameraOf(state).bottom) / (cameraOf(state).zoom || 1);
    return 0.5 - ((y - cameraOf(state).position.y) * PITCH_COS + PITCH_SHIFT) / height;
}

// Keeps the classic [1, 14] clamp, relaxed only as far as needed to keep the
// rider inside its vertical band (low arches routes, high canyon skyways).
export function clampCameraY(state: CameraState, y: number, target: number, band: readonly number[]) {
    const low = Math.min(1, cameraYFor(state, y, required(band[3], 'band[3]') - 0.02));
    const high = Math.max(14, cameraYFor(state, y, required(band[2], 'band[2]') + 0.02));
    return THREE.MathUtils.clamp(target, low, high);
}

export function applyZoom(state: CameraState, zoom: number) {
    frameState(state).zoom = zoom;
    if (Math.abs(cameraOf(state).zoom - zoom) < 1e-5) return;
    cameraOf(state).zoom = zoom;
    cameraOf(state).updateProjectionMatrix();
}

// Applies a view height (u) through the orthographic zoom.
export function applyViewHeight(state: CameraState, frame: CameraFrame, height: number) {
    frame.viewHeight = height;
    applyZoom(state, (cameraOf(state).top - cameraOf(state).bottom) / height);
}

// Every pose writer except the follow: no shake / kick offsets on top.
export function setPose(state: CameraState, x: number, y: number) {
    const frame = frameState(state);
    frame.offX = 0;
    frame.offY = 0;
    cameraOf(state).position.x = x;
    cameraOf(state).position.y = y;
    cameraOf(state).lookAt(x, y - 1.4, -8);
}

// Rider screen position in CSS px (for the HUD overlap check and debug
// tooling); allocation-free.
export function updateRiderScreen(state: CameraState) {
    const frame = frameState(state);
    const width = Math.max(state.stage?.clientWidth ?? 1, 1),
        height = Math.max(state.stage?.clientHeight ?? 1, 1);
    const viewHeight = (cameraOf(state).top - cameraOf(state).bottom) / cameraOf(state).zoom;
    const viewWidth = (cameraOf(state).right - cameraOf(state).left) / cameraOf(state).zoom;
    const screenX = state.x - cameraOf(state).position.x;
    const screenY = (state.y - cameraOf(state).position.y) * PITCH_COS + PITCH_SHIFT;
    frame.riderScreen.x = (0.5 + screenX / viewWidth) * width;
    frame.riderScreen.y = (0.5 - screenY / viewHeight) * height;
    frame.riderScreen.pxPerUnit = height / viewHeight;
}
