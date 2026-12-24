// Fireflies (oasis, dusk/night or mist) and glass moths (ruins, near lanterns):
// world-locked cells across the view, so a scrolling cell always shows the same mote.
import type { Conditions } from '../../wildlife.ts';
import { required } from '../../../shared/required.ts';
import { hash } from '../../world-sequence.ts';
import type { JourneyState } from '../state.ts';
import { terrainHeight } from '../track.ts';
import { TAU, Z } from './constants.ts';
import { scaled } from './conditions.ts';
import { put } from './pool.ts';
import type { Ink, WildlifeFrame, WildlifeSystem } from './types.ts';
import { smoothstep } from '../../../shared/math.ts';

export function drawMotes(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, x: number) {
    const plan = wildlife.plan,
        c = wildlife.conditions;
    if (plan.motes === 'none' || plan.moteCount === 0) return;
    const fireflies = plan.motes === 'fireflies';
    const gate = moteGate(wildlife, c, fireflies);
    if (gate < 0.02) return;
    const count = Math.min(scaled(plan.moteCount, wildlife.density), wildlife.moteKey.length);
    const spacing = (2 * frame.halfW + 4) / count;
    if (spacing !== wildlife.moteSpacing) {
        wildlife.moteSpacing = spacing;
        wildlife.moteKey.fill(NaN);
    }
    const tone: Ink = fireflies ? wildlife.palette.firefly : wildlife.palette.moth;
    const peak = fireflies ? 0.9 : 0.55;
    const base = Math.floor((frame.camX - frame.halfW - 2) / spacing);
    const riderY = Number.isFinite(state.y) ? state.y : 0;
    for (let j = 0; j < count; j++) {
        const cell = base + j,
            slot = ((cell % count) + count) % count;
        if (wildlife.moteKey[slot] !== cell) {
            wildlife.moteKey[slot] = cell;
            wildlife.moteGround[slot] = terrainHeight(state, (cell + 0.5) * spacing);
        }
        drawMote(wildlife, cell, slot, spacing, x, riderY, fireflies, tone, gate, peak);
    }
}

// How strongly the motes show: fireflies follow the night and mist, moths the night and lanterns.
function moteGate(wildlife: WildlifeSystem, c: Conditions, fireflies: boolean): number {
    return fireflies
        ? Math.max(smoothstep(c.night, 0.2, 0.5), wildlife.mistW * 0.8) *
              (1 - wildlife.stormW) *
              (1 - 0.6 * wildlife.drizzleW)
        : Math.max(smoothstep(c.night, 0.08, 0.3), c.mood === 'Cour des lanternes' ? 0.35 : 0) * (1 - wildlife.stormW);
}

function drawMote(
    wildlife: WildlifeSystem,
    cell: number,
    slot: number,
    spacing: number,
    x: number,
    riderY: number,
    fireflies: boolean,
    tone: Ink,
    gate: number,
    peak: number
) {
    const t = wildlife.time;
    const h0 = hash(cell, 311),
        h1 = hash(cell, 312),
        h2 = hash(cell, 313);
    let mx = (cell + h0) * spacing + Math.sin(t * 0.37 + h1 * TAU) * 0.6;
    let my =
        required(wildlife.moteGround[slot], 'moteGround[slot]') + 0.45 + h1 * 2.2 + Math.sin(t * 0.53 + h2 * TAU) * 0.3;
    let mz = Z.motes - h2 * 4;
    if (!fireflies) {
        mx += Math.cos(t * 1.3 + h0 * TAU) * 0.6;
        my += Math.sin(t * 2.1 + h0 * TAU) * 0.4;
    }
    // Drift away from the rider.
    const dx = Math.abs(mx - x);
    if (dx < 2.6 && Math.abs(my - riderY) < 2.5) {
        const push = (2.6 - dx) / 2.6;
        my += push * 1.1;
        mz -= push * 1.5;
    }
    const blink = fireflies
        ? Math.pow(Math.max(0, Math.sin(t * (1.1 + h0 * 1.3) + h2 * TAU)), 3) * 0.85 + 0.12
        : 0.55 + 0.25 * Math.sin(t * 2 + h0 * TAU);
    const k = gate * blink * peak;
    const sx = fireflies ? 0.16 : 0.2 * (1 + 0.35 * Math.sin(t * 19 + h1 * TAU));
    put(wildlife.motes, mx, my, mz, 0, sx, fireflies ? 0.16 : 0.13, 1, tone.r * k, tone.g * k, tone.b * k);
}
