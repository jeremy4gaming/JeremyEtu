// Chasm phrase (Libre only): a push towards a lip, a void, and a guaranteed landing.
import { flyArc, holderLaunch, holderRun } from './guarantee.ts';
import { evalKnots } from './heights.ts';
import {
    GAP_CLEAR_MARGIN,
    GAP_LAND_MARGIN,
    GAP_MAX,
    GAP_MIN,
    GAP_SAFETY,
    PIT_DEPTH,
    RELEASE_EARLY,
} from './constants.ts';
import { round2 } from './math.ts';
import { commit } from './phrases.ts';
import type { ActState, Knots } from './types.ts';
import { RIDER_FOOT } from '../world-sequence.ts';
import { clamp } from '../../shared/math.ts';

// Width = min(target(difficulty), GAP_SAFETY × what the guaranteed line crosses). False when the phrase does not fit,
// or when the chasm would be too narrow.
export function chasm(s: ActState, room: number) {
    const { random, amp, maxSlope, d, line } = s;
    const { profile } = s.ctx;
    const { x, y } = s;
    const L1 = 13 + 6 * random();
    const h = amp * (1.4 + random());
    // The dip is about the kick: the lip sits near the phrase's start height.
    const D = Math.min(h * (0.9 + 0.4 * random()), (maxSlope * L1) / 1.6);
    const L2 = Math.max(6, (1.6 * h) / maxSlope);
    const lipSlope = clamp((1.4 * h) / L2, 0.3, Math.min(0.6, 0.95 * maxSlope));
    const lipDrop = 0.4 + 0.8 * random();
    const bottomX = x + L1,
        bottomY = y - D,
        g0 = round2(bottomX + L2),
        lipY = bottomY + h,
        farY = lipY - lipDrop;
    // Guaranteed line over the final approach (knots after g0 never change it).
    const temp = [...s.knots, bottomX, bottomY, 0, g0, lipY, lipSlope];
    const count = temp.length / 3;
    const heightAt = (at: number) => evalKnots(temp, count, at);
    const run = holderRun(heightAt, x, g0 - RELEASE_EARLY, profile);
    const launch = holderLaunch(heightAt, run, profile, g0);
    const threshold = farY + RIDER_FOOT + GAP_CLEAR_MARGIN;
    const end = flyArc(launch, profile, (_ax, ay, avy) => avy < 0 && ay < threshold);
    const reach = end.x - g0 - GAP_LAND_MARGIN;
    const target = (3.5 + 9 * d) * (0.8 + 0.4 * random());
    const g1 = Math.floor((g0 + Math.min(target, GAP_SAFETY * reach, GAP_MAX)) * 100) / 100;
    const width = g1 - g0;
    if (!(width >= GAP_MIN)) return false;
    const D2 = clamp(-(line(g1 + 20) - farY), 0.4 * amp, 4 * amp);
    const L3 = clamp((2.2 * D2) / maxSlope, 12, 22);
    if (L1 + L2 + width + L3 > room) return false;
    // Sheer walls just inside both lips: the edges read, the pit is deep.
    const list: Knots = [
        [bottomX, bottomY, 0],
        [g0, lipY, lipSlope],
        [g0 + 0.35, lipY - 1.1, -3.5],
        [g0 + width / 2, lipY - PIT_DEPTH, 0],
        [g1 - 0.35, farY - 1.1, 3.5],
        [g1, farY, 0],
        [g1 + L3, farY - D2, 0],
    ];
    const gap = Object.freeze({
        id: s.act * 16 + 12 + s.gaps.length,
        x0: g0,
        x1: g1,
        lipY0: lipY,
        lipY1: farY,
        depth: PIT_DEPTH,
        width,
        reach,
        release: run.x,
        start: x,
    });
    const phrase = { type: 'chasm', lip: round2(g0), land: round2(g1 + L3 + 8) };
    return commit(s, list, phrase, () => {
        s.gaps.push(gap);
        s.lands.push([gap.x0 - 40, gap.x1 + 30]);
        s.relicSpots.push({ kind: 'gap', gap, launch });
    });
}
