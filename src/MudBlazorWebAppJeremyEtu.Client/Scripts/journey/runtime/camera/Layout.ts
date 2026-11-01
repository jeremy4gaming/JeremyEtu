import { FRAME_PROFILES, MIN_PX_PER_UNIT, VIEW_HEIGHTS } from './Tuning.ts';
import { cameraOf, frameState, stageOf } from './Frame.ts';
import type { CameraState, FrameProfile, LayoutClass, ViewBounds } from './Types.ts';

// Same thresholds as Journey.css: desktop ≥1024×600; portrait <700 wide and
// aspect < 0.85; everything else (landscape phones, tablets) is compact.
export function layoutClass(width: number, height: number): LayoutClass {
    if (width >= 1024 && height >= 600) return 'desktop';
    if (width < 700 && width / Math.max(height, 1) < 0.85) return 'portrait';
    return 'compact';
}

// Render.js frustum height at zoom 1 (world units) for a stage width.
export function frustumViewHeight(width: number) {
    return width < 700 ? 15 : 18;
}

// Resting play view height (world units; Environment.resize's base sky size).
export function skyViewHeight(width: number, height: number) {
    if (width < 700 && width / Math.max(height, 1) < 0.85) return 17.25;
    return width < 700 ? 15 : 18;
}

// { base, max } view heights (u) for a layout, Render.js frustum height and
// the stage height in CSS px (readability floor; Infinity = none).
export function viewBounds(
    layout: LayoutClass,
    frustumHeight: number,
    stageHeight: number = Infinity,
    out: ViewBounds = { base: 0, max: 0 }
) {
    const spec = VIEW_HEIGHTS[layout] ?? VIEW_HEIGHTS.desktop;
    out.base = spec.base > 0 ? spec.base : frustumHeight;
    const max = spec.max > 0 ? spec.max : out.base * (spec.scale ?? 1);
    out.max = Math.max(out.base, Math.min(max, stageHeight / MIN_PX_PER_UNIT));
    return out;
}

export function profileFor(state: CameraState): FrameProfile {
    const frame = frameState(state);
    frame.layout = layoutClass(stageOf(state).clientWidth, stageOf(state).clientHeight);
    return FRAME_PROFILES[frame.layout];
}

// Orthographic zoom that turns Render.js's frustum into the profile's base view
// height (1 when none is requested, and never a zoom-out if Render.js already matches).
function profileZoom(state: CameraState, profile: FrameProfile) {
    if (!profile.viewHeight) return 1;
    return Math.min(1, (cameraOf(state).top - cameraOf(state).bottom) / profile.viewHeight);
}

// Resting play zoom for the current stage layout (photo mode re-bases on it
// after a rotation or resize changed the layout).
export function playZoom(state: CameraState) {
    return profileZoom(state, profileFor(state));
}
