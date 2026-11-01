// Camera-derived frame of the wildlife (screen extents and the sky projection).
import type { OrthographicCamera } from 'three/webgpu';
import type { WildlifeFrame, WildlifeSystem } from './types.ts';

export function readFrame(camera: OrthographicCamera, wildlife: WildlifeSystem): WildlifeFrame {
    const frame = wildlife.frame,
        zoom = camera.zoom || 1;
    frame.camX = camera.position.x;
    frame.camY = camera.position.y;
    frame.camZ = camera.position.z;
    frame.halfW = Math.abs(camera.right - camera.left) / 2 / zoom || 16;
    frame.halfH = Math.abs(camera.top - camera.bottom) / 2 / zoom || 9;
    const e = camera.matrixWorld?.elements;
    const upY = e ? e[5] : 1;
    frame.upX = e && Math.abs(upY) > 0.2 ? e[4] : 0;
    frame.upY = e && Math.abs(upY) > 0.2 ? upY : 1;
    frame.upZ = e && Math.abs(upY) > 0.2 ? e[6] : 0;
    return frame;
}

// World y that shows at screen height v (fraction of the half view, 0 = centre,
// +1 = top) for a point at (x, z): accounts for the camera pitch.
export function skyY(frame: WildlifeFrame, x: number, v: number, z: number) {
    return frame.camY + (v * frame.halfH - (x - frame.camX) * frame.upX - (z - frame.camZ) * frame.upZ) / frame.upY;
}

export function onScreen(frame: WildlifeFrame, x: number, margin: number) {
    return x > frame.camX - frame.halfW - margin && x < frame.camX + frame.halfW + margin;
}
