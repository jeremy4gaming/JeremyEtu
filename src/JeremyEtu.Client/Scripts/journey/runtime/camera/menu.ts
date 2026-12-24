import * as THREE from 'three/webgpu';
import { prefersReducedMotion } from '../settings.ts';
import { MENU_PROFILES, MENU_RATE, MENU_SCREENS, RESULT_SCREENS, RESULTS_LIFT, STORM_HOLD } from './tuning.ts';
import { cameraOf } from './frame.ts';
import { applyViewHeight, cameraYFor, setPose, updateRiderScreen } from './pose.ts';
import { titleDrift } from './framing.ts';
import type { CameraFrame } from './types.ts';
import type { JourneyState } from '../state.ts';

// 'photo' | 'follow' | 'title' | 'results' for this frame (allocation-free).
export function cameraMode(state: JourneyState): 'photo' | 'follow' | 'title' | 'results' {
    if (state.photo?.active) return 'photo';
    if (state.playing) return 'follow';
    const screen = state.stage?.parentElement?.dataset['screen'];
    if (screen !== undefined && RESULT_SCREENS.has(screen)) return 'results';
    if (screen !== undefined && MENU_SCREENS.has(screen)) return 'title';
    return state.finished ? 'results' : 'title';
}

// Title / results pose around the idle rider (no simulation step, no scoring).
// The view height eases back to the frustum (zoom 1); reduced motion cuts.
export function frameMenu(
    state: JourneyState,
    frame: CameraFrame,
    mode: 'title' | 'results',
    delta: number,
    rate: number = MENU_RATE
) {
    const menu = MENU_PROFILES[frame.layout];
    const still = prefersReducedMotion(state.settings);
    frame.look = 0;
    const damping = still ? 1 : 1 - Math.exp(-rate * delta);
    const rest = cameraOf(state).top - cameraOf(state).bottom;
    const height = frame.viewHeight > 0 ? THREE.MathUtils.lerp(frame.viewHeight, rest, damping) : rest;
    applyViewHeight(state, frame, Math.abs(height - rest) < 0.01 ? rest : height);
    frame.targetHeight = rest;
    if (mode === 'title' && !still) frame.menuTime += delta;
    const drift = mode === 'title' && !still ? titleDrift(frame.menuTime, frame.drift) : null;
    const width = (cameraOf(state).right - cameraOf(state).left) / cameraOf(state).zoom;
    const targetX = state.x + (0.5 - menu.x) * width + (drift ? drift.x : 0);
    const lift = menu.lift + (mode === 'results' ? RESULTS_LIFT : 0);
    const targetY = cameraYFor(state, state.y, menu.y) + lift + (drift ? drift.y : 0);
    // Reduced motion: camera changes are cuts, not blends.
    const x = THREE.MathUtils.lerp(cameraOf(state).position.x - frame.offX, targetX, damping);
    const y = THREE.MathUtils.lerp(cameraOf(state).position.y - frame.offY, targetY, damping);
    setPose(state, x, y);
    updateRiderScreen(state);
}

// The storm caught the rider: the pose holds STORM_HOLD s so
// the wall engulfs the rider on screen (a slow push-in unless reduced motion),
// then the results blend runs at a slower rate. True while holding.
export function holdForStorm(state: JourneyState, frame: CameraFrame, delta: number, still: boolean) {
    if (!(state.storm.caught && state.finished)) return false;
    if (frame.caughtTime >= STORM_HOLD) return false;
    frame.caughtTime += delta;
    if (!still && frame.viewHeight > 0) applyViewHeight(state, frame, frame.viewHeight * (1 - 0.03 * delta));
    setPose(state, cameraOf(state).position.x - frame.offX, cameraOf(state).position.y - frame.offY);
    updateRiderScreen(state);
    return true;
}
