import { required } from '../../../shared/required.ts';
import type { StormPlume } from '../../VfxRules.ts';
import { STORM_PLUME } from '../../VfxRules.ts';
import { terrainHeight } from '../Track.ts';
import type { JourneyState } from '../State.ts';
import type { Camera, StormFx } from '../StormFx.ts';
import { BACK_QUAD, FRONT_QUAD } from './StormFxGeometry.ts';

// Rewrites the two plume quads of the body mesh (mesh-local: body at (bodyX,
// baseY, 0)); `plume` null collapses them (strength 0, no area). Allocation-free.
export function writePlume(
    state: JourneyState,
    fx: StormFx,
    plume: StormPlume | null,
    left: number,
    camera: Camera,
    bodyX: number
) {
    const geometry = fx.body.geometry;
    const positionAttribute = required(geometry.attributes['position'], 'attributes.position'),
        stormA = required(geometry.attributes['stormA'], 'attributes.stormA'),
        stormC = required(geometry.attributes['stormC'], 'attributes.stormC');
    const pos = positionAttribute.array,
        a = stormA.array,
        c = stormC.array;
    const shown = !!plume;
    if (!shown && !fx.plumeShown) return;
    fx.plumeShown = shown;
    const baseY = fx.body.position.y;
    const zoom = camera.zoom || 1;
    const edgeGround = state.level
        ? terrainHeight(state, Math.max(left, Math.min(state.x - 1, left + 2)))
        : state.y - 0.45;
    const top = camera.position.y + camera.top / zoom + 2;
    const x0 = left - 2 - bodyX,
        gy = edgeGround - baseY;
    const quad = (
        index: number,
        x1: number,
        y0: number,
        y1: number,
        edge: number,
        lean: number,
        wobble: number,
        soft: number,
        strength: number,
        height: number
    ) => {
        const p = index * 12,
            o = index * 16;
        const right = shown && strength > 0 ? x1 : x0;
        pos[p] = x0;
        pos[p + 1] = y0;
        pos[p + 3] = right;
        pos[p + 4] = y0;
        pos[p + 6] = right;
        pos[p + 7] = y1;
        pos[p + 9] = x0;
        pos[p + 10] = y1;
        for (let v = 0; v < 4; v++) {
            a[o + v * 4] = edge;
            a[o + v * 4 + 1] = lean;
            a[o + v * 4 + 2] = wobble;
            a[o + v * 4 + 3] = soft;
            c[o + v * 4] = gy;
            c[o + v * 4 + 1] = shown ? strength : 0;
            c[o + v * 4 + 2] = height;
        }
    };
    if (shown) {
        const back = plume,
            front = plume.front;
        quad(
            BACK_QUAD,
            left + back.extent - bodyX,
            gy - 4,
            top - baseY,
            left + back.edge - bodyX,
            back.lean,
            back.wobble,
            back.soft,
            back.strength,
            Math.max(4, top - edgeGround)
        );
        quad(
            FRONT_QUAD,
            left + front.extent - bodyX,
            gy - 2.4,
            gy + STORM_PLUME.frontHeight + 0.6,
            left + front.edge - bodyX,
            0,
            front.wobble,
            front.soft,
            front.strength,
            1
        );
    } else {
        quad(BACK_QUAD, x0, 0, 0, 0, 0, 1, 1, 0, 1);
        quad(FRONT_QUAD, x0, 0, 0, 0, 0, 1, 1, 0, 1);
    }
    positionAttribute.needsUpdate = true;
    stormA.needsUpdate = true;
    stormC.needsUpdate = true;
}
