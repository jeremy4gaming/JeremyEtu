import { stormVignette, stormVignetteReach } from '../../VfxRules.ts';
import type { JourneyState } from '../State.ts';
import type { Camera, StormFrame, StormFx } from '../StormFx.ts';

// Overlay: edge vignette, last-chance pulse, catch engulf.
export function updateOverlay(state: JourneyState, fx: StormFx, camera: Camera, f: StormFrame, engulf: number) {
    const u = fx.uniforms;
    const vignette = stormVignette(f.danger, f.danger > 0 && f.lastChance);
    if ((vignette > 0.01 || engulf > 0.001) && !state.photo?.active) {
        u.vignette.value = vignette;
        u.engulf.value = engulf;
        u.sweep.value = f.motion ? 0 : 1;
        u.span.value = engulf > 0.001 ? 1 : 0.5;
        // V6: before the catch the edge darkening stops short of the rider (portrait
        // riders sit at x ≈ 0.2–0.4 of the width, inside the V4 0.46 reach).
        u.clear.value = f.caught ? 0.46 : stormVignetteReach(f.riderOffset / f.viewW, f.viewW);
        placeOverlay(fx.overlay, camera, u.span.value);
        fx.overlay.visible = true;
    } else {
        fx.overlay.visible = false;
    }
}

// A screen quad 1 u in front of the orthographic camera, covering the left `span`
// of the view (the whole view during the engulf). Camera basis from matrixWorld.
function placeOverlay(overlay: StormFx['overlay'], camera: Camera, span: number) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements,
        zoom = camera.zoom || 1;
    const viewW = (camera.right - camera.left) / zoom,
        viewH = (camera.top - camera.bottom) / zoom;
    const width = viewW * span * 1.002,
        height = viewH * 1.04;
    const cx = camera.left / zoom + width / 2,
        cy = (camera.top + camera.bottom) / 2 / zoom;
    const p = camera.position;
    overlay.position.set(
        p.x + e[0] * cx + e[4] * cy - e[8],
        p.y + e[1] * cx + e[5] * cy - e[9],
        p.z + e[2] * cx + e[6] * cy - e[10]
    );
    overlay.quaternion.copy(camera.quaternion);
    overlay.scale.set(width, height, 1);
}
