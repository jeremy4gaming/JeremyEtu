// Aspect Flow à chaque image : l'easing marche / arrêt, le ruban et l'aura, la chaleur des traînées
// et les traînées de vitesse (un InstancedMesh, ancré à la caméra).
import { flowVisual, speedStreakCount, VFX_CAPACITY } from '../../VfxRules.ts';
import type { JourneyState } from '../State.ts';
import { required } from '../../../shared/required.ts';
import type { FeedbackVfx } from './types.ts';

export function applyTrailWarmth(vfx: FeedbackVfx, state: JourneyState, warm: number) {
    if (!vfx.trailBase || !state.trailMaterial) return;
    if (Math.abs(warm - vfx.trailWarm) < 0.004 && !(warm === 0 && vfx.trailWarm !== 0)) return;
    vfx.trailWarm = warm;
    state.trailMaterial.color.copy(vfx.trailBase).lerp(vfx.warm, Math.min(1, warm));
}

// Flow on/off easing, ribbon + aura, trail warmth.
export function updateFlowFx(state: JourneyState, dt: number) {
    const vfx = state.vfx,
        flow = state.flow;
    if (!vfx) return;
    const on = !!flow?.enabled && !!flow.active && state.playing && !(state.wipeout > 0);
    if (on) vfx.flowLevel = flow.level || 1;
    vfx.flow += ((on ? 1 : 0) - vfx.flow) * Math.min(1, dt * (on ? 5 : 1.6));
    if (!on && vfx.flow < 0.003) vfx.flow = 0;
    const visual = flowVisual(vfx.flowLevel, vfx.flow, vfx.visual);
    vfx.ribbon.setLimit(vfx.tier.ribbon);
    vfx.ribbon.update(dt, state.x, state.y - 0.2, visual.ribbon, visual.width, visual.aura);
    applyTrailWarmth(vfx, state, visual.trailWarm);
}

// Speed streaks: one InstancedMesh (T·S·assetLocal per instance, camera-anchored).
export function updateSpeedStreaks(state: JourneyState, timestamp: number) {
    const vfx = state.vfx,
        camera = state.camera;
    const streaks = vfx?.streaks;
    if (!vfx || !streaks || !camera) return;
    const flowing = vfx.flow > 0.05;
    const capacity = Math.min(VFX_CAPACITY.speedStreaks, flowing ? vfx.tier.flowStreaks : vfx.tier.speedStreaks);
    const boost = vfx.visual.streakBoost;
    const count = state.playing ? speedStreakCount(state.speed, capacity, boost, vfx.motion) : 0;
    if (count === 0) {
        streaks.mesh.visible = false;
        return;
    }
    const rush = Math.min(1.4, Math.max(0, (state.speed - 10) / 18) + boost);
    const camX = camera.position.x,
        camY = camera.position.y;
    const m = streaks.relative,
        out = streaks.mesh.instanceMatrix.array;
    const sx = 0.65 + rush * 1.6,
        sy = 0.6;
    // CameraAgent V4 zoom (view up to ~53 u wide): the pattern spreads with 1 / zoom.
    const spread = 1 / (camera.zoom || 1);
    for (let index = 0; index < count; index++) {
        const cycle = (timestamp * (0.0002 + rush * 0.0005) + index * 0.618) % 1;
        const px = (16 - cycle * 38) * spread,
            py = (-5 + (index % 5) * 2.1) * spread,
            pz = 3.8 - index * 0.18;
        const o = index * 16;
        for (let c = 0; c < 4; c++) {
            out[o + c * 4] = sx * elementAt(m, c * 4);
            out[o + c * 4 + 1] = sy * elementAt(m, c * 4 + 1);
            out[o + c * 4 + 2] = elementAt(m, c * 4 + 2);
            out[o + c * 4 + 3] = elementAt(m, c * 4 + 3);
        }
        out[o + 12] = elementAt(out, o + 12) + px;
        out[o + 13] = elementAt(out, o + 13) + py;
        out[o + 14] = elementAt(out, o + 14) + pz;
    }
    streaks.mesh.position.set(camX, camY, 0);
    streaks.mesh.count = count;
    streaks.mesh.instanceMatrix.needsUpdate = true;
    streaks.mesh.visible = true;
}

// Instance and relative matrices are fixed-size (16 floats), indexed inside that size by construction.
function elementAt(values: ArrayLike<number>, index: number) {
    return required(values[index], 'matrix element');
}
