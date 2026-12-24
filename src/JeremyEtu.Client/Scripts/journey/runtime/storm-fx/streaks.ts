import { STORM_OVERTAKE, STORM_STREAK_Z, stormOvertakeCount, stormStreakCount } from '../../vfx-rules.ts';
import type { JourneyState } from '../state.ts';
import type { Camera, StormFrame, StormFx, VfxTier } from '../storm-fx.ts';
import { smooth } from '../../../shared/math.ts';

// Streaks: forward-blowing dust from inside the wall toward the rider, behind it.
// From danger 0.6 a share of them overtake the rider (still behind it in
// depth, z ≤ STORM_STREAK_Z.max < RIDER_Z): the storm is felt passing you.
export function updateStreaks(state: JourneyState, fx: StormFx, camera: Camera, tier: VfxTier, f: StormFrame) {
    const danger = f.danger;
    const streakCount = Math.min(fx.capacity, stormStreakCount(tier.stormStreaks, danger));
    const overtake = f.caught ? 0 : stormOvertakeCount(streakCount, danger, f.motion);
    const reach = smooth((danger - 0.45) / 0.55);
    const from = Math.max(f.frontX - 14, f.left - 3);
    const to = Math.min(
        state.x - 1.5 + f.roll,
        Math.max(f.frontX + 6 + 8 * danger, f.left + f.viewW * (0.1 + 0.3 * reach))
    );
    if (streakCount > 0 && (to - from > 2 || overtake > 0)) {
        const liveCount = writeStreaks(state, fx, camera, f, streakCount, overtake, from, Math.max(0, to - from));
        fx.streaks.material.opacity = 0.28 + 0.34 * reach;
        fx.streaks.material.color.copy(fx.streakColor).multiplyScalar(fx.uniforms.tint.value);
        fx.streaks.visible = liveCount > 0;
    } else {
        fx.streaks.visible = false;
    }
}

function writeStreaks(
    state: JourneyState,
    fx: StormFx,
    camera: Camera,
    f: StormFrame,
    count: number,
    overtake: number,
    from: number,
    span: number
) {
    const matrices = fx.streaks.instanceMatrix.array;
    const time = f.time;
    const anchorX = Math.round(camera.position.x),
        baseY = Number.isFinite(fx.baseY) ? fx.baseY : state.y - 0.5;
    const riderY = state.y - 0.4;
    const passFrom = f.left - 2,
        passSpan = f.riderOffset + 2 + f.viewW * STORM_OVERTAKE.ahead;
    let liveCount = 0;
    for (let i = 0; i < count; i++) {
        let x, y, length, z;
        if (i < overtake) {
            const phase = (time * (1.1 + (i % 3) * 0.2) + i * 0.618034) % 1;
            x = passFrom + phase * passSpan;
            y = riderY - 1 + ((i * 0.381966) % 1) * 3.2 + Math.sin(time * 3 + i) * 0.2;
            length = (1.8 + (i % 3) * 0.8) * Math.sin(Math.PI * phase);
            z = STORM_STREAK_Z.min + ((i % 3) / 2) * (STORM_STREAK_Z.max - STORM_STREAK_Z.min);
        } else {
            if (!(span > 2)) continue;
            const phase = (time * (0.55 + (i % 5) * 0.09) * (f.motion ? 0.5 : 1) + i * 0.618034) % 1;
            x = from + phase * span;
            y = baseY + (riderY - baseY) * phase + ((i * 0.381966) % 1) * 5.5 - 0.3 + Math.sin(time * 2 + i) * 0.35;
            length = (1.2 + (i % 4) * 0.7) * Math.sin(Math.PI * phase);
            z = STORM_STREAK_Z.min + ((i % 5) / 4) * (STORM_STREAK_Z.max - STORM_STREAK_Z.min);
        }
        const o = liveCount++ * 16;
        matrices[o] = length;
        matrices[o + 5] = 1;
        matrices[o + 10] = 1;
        matrices[o + 12] = x - anchorX;
        matrices[o + 13] = y;
        matrices[o + 14] = z;
    }
    fx.streaks.position.set(anchorX, 0, 0);
    fx.streaks.count = liveCount;
    fx.streaks.instanceMatrix.needsUpdate = true;
    return liveCount;
}
