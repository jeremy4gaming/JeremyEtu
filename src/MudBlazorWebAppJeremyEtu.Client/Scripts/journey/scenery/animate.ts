import type * as THREE from 'three/webgpu';

// Horizons 3.0 V6 (CameraAgent, ISS-041): the dunes hero balloon. At 1.75 × and
// +6 u its envelope top sat ≈ 13.6 u over the dunes, above the resting 18 u
// view (the rider is framed ≈ 11.5 u under the top edge), so a cut basket read
// as a floating rock. Now: smaller and lower (envelope top ≈ 10.7 u over its
// ground), and it floats in a sky band: each frame its envelope top is soft-
// clamped (C¹ knee, no kink) to ≥ `margin` of the view height under the top
// edge, clear of the top HUD row, at every zoom (18 → 30 u), aspect and camera
// height. The clamp only ever lowers it (reads as parallax on a distant object).
// Asset: basket y 0.30, envelope top y 4.30 (scenery.glb, local units).
export const BALLOON = Object.freeze({
    scale: 1.4,
    altitude: 4.6,
    bob: 0.45,
    bottom: 0.3,
    top: 4.3,
    margin: 0.1,
    knee: 0.05,
});

// World-y lift (≤ 0) that keeps a point at world (y, z) at least `margin` × the
// view height under the top edge of an orthographic `camera` (pitch from its
// quaternion; x-independent for this rig). Soft: the offset eases in over the
// last `knee` × view height, so the prop never snaps. Pure, allocation-free.
function skyBandLift(
    camera: Pick<THREE.OrthographicCamera, 'zoom' | 'top' | 'bottom' | 'position'> & {
        quaternion?: { x: number; y: number; z: number; w: number };
    },
    y: number,
    z: number,
    margin = BALLOON.margin,
    knee = BALLOON.knee
) {
    const q = camera.quaternion ?? { x: 0, y: 0, z: 0, w: 1 };
    const upY = 1 - 2 * (q.x * q.x + q.z * q.z),
        upZ = 2 * (q.y * q.z + q.w * q.x);
    const zoom = camera.zoom || 1,
        height = (camera.top - camera.bottom) / zoom;
    const s = (y - camera.position.y) * upY + (z - camera.position.z) * upZ;
    const limit = camera.top / zoom - margin * height,
        k = Math.max(1e-6, knee * height);
    if (s <= limit - k) return 0;
    const soft = limit - k * Math.exp(-(s - (limit - k)) / k);
    return (soft - s) / Math.max(0.2, upY);
}

// `camera` (optional, V6): the play / menu camera after it moved this frame; the
// floating balloon stays in its sky band (skyBandLift). null (photo mode) keeps
// the last lift, so a photo pan or zoom never drags the balloon along.
export function animateScenery(
    chunks: Iterable<THREE.Object3D>,
    elapsed: number,
    camera: THREE.OrthographicCamera | null = null
) {
    for (const chunk of chunks) {
        const animated = chunk.userData['scenery']?.userData.animated;
        if (!animated) continue;
        for (const object of animated) {
            if (object.userData.float) {
                const y = object.userData.baseY + Math.sin(elapsed * 0.8 + object.position.x) * BALLOON.bob;
                if (camera)
                    object.userData.lift = skyBandLift(camera, y + (object.userData.top ?? 0), object.position.z);
                object.position.y = y + (object.userData.lift ?? 0);
                object.rotation.z = Math.sin(elapsed * 0.44) * 0.025;
            } else {
                object.rotation.z = Math.sin(elapsed * 1.7 + object.userData.phase) * object.userData.sway;
            }
        }
    }
}
