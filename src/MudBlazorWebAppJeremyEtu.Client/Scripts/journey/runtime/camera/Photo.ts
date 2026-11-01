import * as THREE from 'three/webgpu';
import { prefersReducedMotion } from '../Settings.ts';
import { PHOTO_PAN, PHOTO_RATE, PHOTO_ZOOM_MAX } from './Tuning.ts';
import { cameraOf, frameState } from './Frame.ts';
import { applyZoom, setPose, updateRiderScreen } from './Pose.ts';
import type { CameraState, Frustum, PhotoLimits, PhotoView, Vec2 } from './Types.ts';

// PhotoMode.js owns `state.photo` (entry pose, target view, limits) and the input;
// this section owns the math and the per-frame pose. The simulation is paused,
// so state.x never moves and the streamed chunks (current ±2) stay put.
//
// Limits (presentation.md §4.11, risk R5):
//  - pan: the visible rectangle stays inside the entry view grown by ±PHOTO_PAN,
//    cut to the streamed chunk range (never past unbuilt terrain) except where
//    the entry view itself already showed it (spawn: the play frame sees x < 0);
//  - zoom: in only, up to PHOTO_ZOOM_MAX × the entry zoom, never out past the
//    entry / resting play zoom (V4: Environment refits the sky plane to the
//    zoomed frustum every frame, so no zoom shows its edge; the limit keeps the
//    photo framing inside the streamed, already-seen world).

// [min, max) world x covered by the streamed chunks, or null when none.
export function loadedRange(chunkIndices: Iterable<number>, chunkSize: number): { min: number; max: number } | null {
    let first = Infinity,
        last = -Infinity;
    for (const index of chunkIndices) {
        if (index < first) first = index;
        if (index > last) last = index;
    }
    return first > last ? null : { min: first * chunkSize, max: (last + 1) * chunkSize };
}

// entry: { x, y, zoom } camera pose when photo mode opened; frustum: { width,
// height } of the camera at zoom 1; loaded: loadedRange(). Pure.
export function photoLimits(
    entry: PhotoView,
    frustum: Frustum,
    skyHeight: number,
    loaded: { min: number; max: number } | null = null,
    pan: Vec2 = PHOTO_PAN,
    zoomMax: number = PHOTO_ZOOM_MAX
): PhotoLimits {
    const entryZoom = entry.zoom > 0 ? entry.zoom : 1;
    const halfWidth = frustum.width / (2 * entryZoom),
        halfHeight = frustum.height / (2 * entryZoom);
    const skyZoom = skyHeight > 0 ? frustum.height / skyHeight : entryZoom;
    let left = entry.x - halfWidth - pan.x,
        right = entry.x + halfWidth + pan.x;
    if (loaded) {
        left = Math.min(entry.x - halfWidth, Math.max(left, loaded.min));
        right = Math.max(entry.x + halfWidth, Math.min(right, loaded.max));
    }
    return {
        minZoom: Math.min(entryZoom, skyZoom),
        maxZoom: entryZoom * zoomMax,
        left,
        right,
        bottom: entry.y - halfHeight - pan.y,
        top: entry.y + halfHeight + pan.y,
    };
}

function clampCentered(value: number, low: number, high: number) {
    return low > high ? (low + high) / 2 : Math.max(low, Math.min(high, value));
}

// Clamps view { x, y, zoom } in place so the visible rectangle stays inside limits.
export function clampPhotoView(view: PhotoView, limits: PhotoLimits, frustum: Frustum) {
    view.zoom = Math.max(limits.minZoom, Math.min(limits.maxZoom, view.zoom));
    const halfWidth = frustum.width / (2 * view.zoom),
        halfHeight = frustum.height / (2 * view.zoom);
    view.x = clampCentered(view.x, limits.left + halfWidth, limits.right - halfWidth);
    view.y = clampCentered(view.y, limits.bottom + halfHeight, limits.top - halfHeight);
    return view;
}

// Zooms by `factor` about a focus point (camera-plane units) that stays under
// the cursor / pinch centre, then clamps. Pure apart from mutating `view`.
export function zoomPhotoView(
    view: PhotoView,
    factor: number,
    limits: PhotoLimits,
    frustum: Frustum,
    focusX: number = view.x,
    focusY: number = view.y
) {
    const zoom = Math.max(limits.minZoom, Math.min(limits.maxZoom, view.zoom * factor));
    const keep = view.zoom / zoom;
    view.x = focusX - (focusX - view.x) * keep;
    view.y = focusY - (focusY - view.y) * keep;
    view.zoom = zoom;
    return clampPhotoView(view, limits, frustum);
}

// Per frame while photo mode is active: ease toward the target view, or cut
// (pointer drags, capture, reduced motion). No horizon roll, no drift.
export function framePhoto(state: CameraState, delta: number) {
    const photo = state.photo,
        camera = cameraOf(state);
    if (!photo || !photo.view) return;
    const view = photo.view;
    const cut = photo.snap || prefersReducedMotion(state.settings);
    photo.snap = false;
    const t = cut ? 1 : 1 - Math.exp(-PHOTO_RATE * delta);
    applyZoom(state, cut ? view.zoom : THREE.MathUtils.lerp(camera.zoom, view.zoom, t));
    setPose(
        state,
        THREE.MathUtils.lerp(camera.position.x, view.x, t),
        THREE.MathUtils.lerp(camera.position.y, view.y, t)
    );
    updateRiderScreen(state);
}

// Exit: cut back to the pose photo mode was entered from.
export function restoreCameraPose(state: CameraState, pose: PhotoView | null | undefined) {
    if (!state.camera || !pose) return;
    applyZoom(state, pose.zoom);
    // The follow resumes from this zoom (no pop back to the pre-photo height).
    frameState(state).viewHeight = (cameraOf(state).top - cameraOf(state).bottom) / (pose.zoom || 1);
    setPose(state, pose.x, pose.y);
    updateRiderScreen(state);
}
