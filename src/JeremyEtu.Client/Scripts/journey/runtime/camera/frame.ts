import type { CameraFrame } from './types.ts';
import type { JourneyState } from '../state.ts';

export function cameraOf(state: JourneyState) {
    const camera = state.camera;
    if (!camera) throw new TypeError('Journey camera is not created');
    return camera;
}

export function frameState(state: JourneyState): CameraFrame {
    if (!state.cameraFrame) {
        const created: CameraFrame = {
            layout: 'desktop',
            zoom: 1,
            look: 0,
            mode: 'title',
            menuTime: 0,
            drift: { x: 0, y: 0 },
            riderScreen: { x: 0, y: 0, pxPerUnit: 0 },
            // (read-only outside camera.ts): current / target view height (u),
            // filtered speed and its hysteresis hold, eased Flow / storm blends,
            // last-chance shake envelope, zoom punch, landing-kick spring, the
            // damped pose without shake/kick (base) and those offsets, respawn
            // progress (1 = idle; VFX may fade on it), seconds held after a catch
            // and the ballistic landing prediction.
            viewHeight: 0,
            targetHeight: 0,
            speed: 0,
            speedHold: 0,
            flow: 0,
            storm: 0,
            shake: 0,
            punch: 0,
            lastChance: false,
            kick: 0,
            kickV: 0,
            offX: 0,
            offY: 0,
            time: 0,
            shakeOut: { x: 0, y: 0 },
            wasGrounded: true,
            airVy: 0,
            airTime: 0,
            lastX: NaN,
            falls: 0,
            respawnT: 1,
            respawnFromX: 0,
            respawnFromY: 0,
            caughtTime: 0,
            bounds: { base: 18, max: 26 },
            landing: { valid: false, x: 0, y: 0, t: 0, ground: 0 },
        };
        state.cameraFrame = created;
    }
    return state.cameraFrame;
}
