// Render-time interpolation of a moving body (Journey rider, Echo hero) between fixed simulation steps.
// The simulation runs at a fixed 120 Hz; on displays whose refresh rate is not a multiple of it
// (144, 165 Hz...) some frames get no new step and the rider would advance unevenly. The render
// phase therefore shows the pose `alpha` of the way between the last two steps, then puts the
// simulated pose back so the next step is untouched (the simulation stays deterministic).

// `rotation` is optional: bodies without one are interpolated on x and y only.
export interface RiderPose {
    x: number;
    y: number;
    rotation?: number;
}

interface Sample {
    x: number;
    y: number;
    rotation: number;
}

export interface RenderInterpolation {
    prev: Sample;
    saved: Sample;
    shown: Sample;
    blended: boolean;
}

// A bigger move than these within one step is a teleport (chasm fall, restart, rail latch):
// it is shown as is instead of sweeping across the gap.
export const MAX_STEP_JUMP = { x: 1, y: 2, rotation: 1.2 };

export function createInterpolation(): RenderInterpolation {
    return {
        prev: { x: 0, y: 0, rotation: 0 },
        saved: { x: 0, y: 0, rotation: 0 },
        shown: { x: 0, y: 0, rotation: 0 },
        blended: false,
    };
}

export function captureBeforeStep(interpolation: RenderInterpolation, pose: RiderPose) {
    interpolation.prev.x = pose.x;
    interpolation.prev.y = pose.y;
    interpolation.prev.rotation = pose.rotation ?? 0;
}

// Replaces `pose` by the blend of the previous and current pose. Returns true when it did, in
// which case restorePose must be called once rendering is done.
export function blendPose(interpolation: RenderInterpolation, pose: RiderPose, alpha: number): boolean {
    interpolation.blended = false;
    if (!(alpha > 0) || !Number.isFinite(alpha)) return false;
    const t = Math.min(alpha, 1),
        prev = interpolation.prev,
        rotation = pose.rotation ?? prev.rotation;
    const smooth =
        Math.abs(pose.x - prev.x) <= MAX_STEP_JUMP.x &&
        Math.abs(pose.y - prev.y) <= MAX_STEP_JUMP.y &&
        Math.abs(rotation - prev.rotation) <= MAX_STEP_JUMP.rotation;
    if (!smooth) return false;
    const saved = interpolation.saved;
    saved.x = pose.x;
    saved.y = pose.y;
    saved.rotation = rotation;
    pose.x = prev.x + (saved.x - prev.x) * t;
    pose.y = prev.y + (saved.y - prev.y) * t;
    if (pose.rotation !== undefined) pose.rotation = prev.rotation + (saved.rotation - prev.rotation) * t;
    interpolation.shown.x = pose.x;
    interpolation.shown.y = pose.y;
    interpolation.shown.rotation = pose.rotation ?? 0;
    interpolation.blended = true;
    return true;
}

export function restorePose(interpolation: RenderInterpolation, pose: RiderPose) {
    if (!interpolation.blended) return;
    interpolation.blended = false;
    const { saved, shown } = interpolation;
    // Something wrote the pose during the render phase (a restart, a teleport): that write wins.
    if (pose.x !== shown.x || pose.y !== shown.y || (pose.rotation ?? 0) !== shown.rotation) return;
    pose.x = saved.x;
    pose.y = saved.y;
    if (pose.rotation !== undefined) pose.rotation = saved.rotation;
}
