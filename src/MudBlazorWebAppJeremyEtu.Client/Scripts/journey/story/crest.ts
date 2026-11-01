import { JUMP_LOOKAHEAD, launchSpeed, launchVelocity } from '../WorldSequence.ts';
import { GRAVITY, RIDER_FOOT } from '../Features.ts';
import { MAX_LOCAL, MEMORY_REACH_X, MEMORY_REACH_Y } from './constants.ts';
import { memoryReach } from './reach.ts';
import type { GroundFn, Memory, StoryWorld } from './types.ts';

export const CREST_MEMORY_LIFT = 4.4; // flat-ground equivalent (tap apex 3.03 + window 1.3 + margin)
export const CREST_TAP_MARGIN = 0.12; // u between the memory window and the highest tap-jump arc
const CREST_MEMORY_LOCAL = 182; // after the passage, before zone B demands
const CREST_RUN_UP = 34; // u of take-offs checked (a 28 m/s tap jump reaches 31 u)
// Tap speeds checked: the climb rule applies up to 20 m/s (the design range);
// 24–28 m/s count their impulse only (nobody holds 28 m/s up a terrace), which
// keeps the old flat-ground guarantee (a 28 m/s tap apex is 3.03 u).
const CREST_SPEEDS = Object.freeze([7.2, 8.5, 10, 11.5, 13, 15, 17, 18.5, 20, 24, 28]);
const CREST_CLIMB_SPEED = 20;

// Just above every tap jump (charge 0, 7.2–20 m/s) taken from the run-up, so a
// tap jump misses it and a charged jump takes it. R4: the height follows the
// tap arcs themselves (take-off slope, look-ahead climb and distance included)
// instead of "4.4 above the highest ground of the last 30 u", which put a crest
// behind a far rise out of reach of full charges below ~10 m/s (ch1's first
// memory, 6.9 u above its ground). On flat ground both rules agree (4.45 vs 4.4).
export function tapCeiling(ground: GroundFn, x: number) {
    let high = -Infinity;
    const near = x - MEMORY_REACH_X,
        far = x + MEMORY_REACH_X;
    for (let x0 = x - CREST_RUN_UP; x0 <= far; x0 += 1) {
        const y0 = ground(x0) + RIDER_FOOT;
        const slope = (ground(x0 + 0.25) - ground(x0 - 0.25)) * 2;
        for (let i = 0; i < CREST_SPEEDS.length; i++) {
            const v = CREST_SPEEDS[i];
            const x1 = x0 + v * JUMP_LOOKAHEAD;
            const ahead = (ground(x1 + 0.25) - ground(x1 - 0.25)) * 2;
            const vy =
                v > CREST_CLIMB_SPEED
                    ? launchVelocity(v, Math.min(0, slope), 0)
                    : Math.max(launchVelocity(v, slope, 0), launchVelocity(v, slope, 0, ahead));
            // Follow the arc until it meets the ground (as Simulation lands it);
            // keep its highest point inside the memory's x window.
            for (let d = 0; x0 + d <= far; d += 0.5) {
                const t = d / v;
                const y = y0 + vy * t - GRAVITY * 0.5 * t * t;
                if (d > 0.5 && y < ground(x0 + d) + RIDER_FOOT) break;
                if (x0 + d >= near && y > high) high = y;
                // The window's far edge (the loop step may skip it).
                if (x0 + d + 0.5 > far && x0 + d < far) {
                    const tf = (far - x0) / v;
                    high = Math.max(high, y0 + vy * tf - GRAVITY * 0.5 * tf * tf);
                }
            }
        }
    }
    return high;
}

// The crest slides within CREST_SLIDE of local 182 to the spot whose run-up
// asks the least lift: on a steep terrace the climb rule launches a fast tap as
// high as a full charge, so no height there separates the two jumps.
const CREST_SLIDE = Object.freeze([182, 180, 184, 178, 186, 176]);
const CREST_CHECK_SPEEDS = Object.freeze([8.5, 11]); // a full charge must take it at both

// Does a jump (full charge by default) from the run-up (30 u) at `speed` pass
// through the window? Arcs end where they meet the ground, as in Simulation.
export function chargedReach(ground: GroundFn, memory: Memory, speed: number, charge = 1) {
    const v = launchSpeed(speed, charge);
    for (let x0 = memory.x - 30; x0 < memory.x - 1; x0 += 0.5) {
        const slope = (ground(x0 + 0.25) - ground(x0 - 0.25)) * 2;
        const x1 = x0 + v * JUMP_LOOKAHEAD;
        const vy = launchVelocity(speed, slope, charge, (ground(x1 + 0.25) - ground(x1 - 0.25)) * 2);
        const y0 = ground(x0) + RIDER_FOOT;
        for (let d = 0.25; x0 + d <= memory.x + MEMORY_REACH_X; d += 0.25) {
            const t = d / v,
                y = y0 + vy * t - GRAVITY * 0.5 * t * t;
            if (y < ground(x0 + d) + RIDER_FOOT) break;
            if (memoryReach(memory, x0 + d, y, null)) return true;
        }
    }
    return false;
}

// Placement-time only: the arcs above re-read the same ground points many times.
function memoGround(ground: GroundFn) {
    const cache = new Map<number, number>();
    return (x: number) => {
        let value = cache.get(x);
        if (value === undefined) {
            value = ground(x);
            cache.set(x, value);
        }
        return value;
    };
}

export function placeCrest(world: StoryWorld, base: number, maxLocal = MAX_LOCAL): Memory | null {
    const ground = memoGround(world.ground);
    let best: Memory | null = null,
        bestLift = Infinity;
    for (let i = 0; i < CREST_SLIDE.length; i++) {
        const local = CREST_SLIDE[i];
        if (local > maxLocal) continue;
        const x = base + local;
        const y = tapCeiling(ground, x) + MEMORY_REACH_Y + CREST_TAP_MARGIN;
        // Tie-break toward 182 (a quarter unit of lift per 2 u of slide).
        const lift = y - ground(x) + Math.abs(local - CREST_MEMORY_LOCAL) * 0.125;
        if (lift >= bestLift) continue;
        const memory: Memory = { kind: 'crest', route: null, x, y };
        // Reachable by construction, or not placed here (the plan falls back).
        if (!CREST_CHECK_SPEEDS.every((speed) => chargedReach(ground, memory, speed))) continue;
        bestLift = lift;
        best = memory;
    }
    return best;
}
