import { FRAME_PROFILES, MIN_PX_PER_UNIT, VIEW_HEIGHTS } from './tuning.ts';
import { cameraOf, frameState } from './frame.ts';
import type { FrameProfile, LayoutClass, ViewBounds } from './types.ts';
import type { JourneyState } from '../state.ts';

// Same thresholds as journey.css: desktop ≥1024×600; portrait <700 wide and
// aspect < 0.85; everything else (landscape phones, tablets) is compact.
export function layoutClass(width: number, height: number): LayoutClass {
    if (width >= 1024 && height >= 600) return 'desktop';
    if (width < 700 && width / Math.max(height, 1) < 0.85) return 'portrait';
    return 'compact';
}

// render.ts frustum height at zoom 1 (world units) for a stage width.
export function frustumViewHeight(width: number) {
    return width < 700 ? 15 : 18;
}

// Resting play view height (world units; the base size of the sky in environment.ts).
export function skyViewHeight(width: number, height: number) {
    if (width < 700 && width / Math.max(height, 1) < 0.85) return 17.25;
    return width < 700 ? 15 : 18;
}

// { base, max } view heights (u) for a layout, render.ts frustum height and
// the stage height in CSS px (readability floor; Infinity = none).
export function viewBounds(
    layout: LayoutClass,
    frustumHeight: number,
    stageHeight: number = Infinity,
    out: ViewBounds = { base: 0, max: 0 }
) {
    const spec = VIEW_HEIGHTS[layout];
    out.base = spec.base > 0 ? spec.base : frustumHeight;
    const max = spec.max > 0 ? spec.max : out.base * (spec.scale ?? 1);
    out.max = Math.max(out.base, Math.min(max, stageHeight / MIN_PX_PER_UNIT));
    return out;
}

export function profileFor(state: JourneyState): FrameProfile {
    const frame = frameState(state);
    frame.layout = layoutClass(state.size.width, state.size.height);
    return FRAME_PROFILES[frame.layout];
}

// Orthographic zoom that turns render.ts's frustum into the profile's base view
// height (1 when none is requested, and never a zoom-out if render.ts already matches).
function profileZoom(state: JourneyState, profile: FrameProfile) {
    if (!profile.viewHeight) return 1;
    return Math.min(1, (cameraOf(state).top - cameraOf(state).bottom) / profile.viewHeight);
}

// Resting play zoom for the current stage layout (photo mode re-bases on it
// after a rotation or resize changed the layout).
export function playZoom(state: JourneyState) {
    return profileZoom(state, profileFor(state));
}
