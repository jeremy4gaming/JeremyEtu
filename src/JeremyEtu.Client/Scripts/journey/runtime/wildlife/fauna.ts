// Birds: a far flock on the mid-ridge layer, and a perched group on the backdrop
// that bursts up and away when the rider nears.
import { TURN } from '../../../shared/math.ts';
import { jitter, PALETTE, Z } from './constants.ts';
import type { JourneyState } from '../state.ts';
import { shade } from './ink.ts';
import { put } from './pool.ts';
import { scaled } from './conditions.ts';
import { onScreen, skyY } from './view.ts';
import type { Ink, WildlifeFrame, WildlifeSystem } from './types.ts';

const FLOCK_PARALLAX = 0.3;
const FLUSH_SECONDS = 3.6;
const FLAP_RATE: Readonly<Record<string, number>> = Object.freeze({ desert: 10, canyon: 13, oasis: 11, ruins: 7 });

// A far flock on the mid-ridge layer, drifting on a Lissajous path.
export function drawFlock(wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, dt: number) {
    const plan = wildlife.plan,
        t = wildlife.time;
    const target = plan.flock * wildlife.dayW * (1 - wildlife.stormW) * wildlife.density;
    // Counts ease (a weather or dusk change thins the flock instead of popping it).
    wildlife.flockLive += (target - wildlife.flockLive) * Math.min(1, dt * 1.5);
    if (dt === 0 && wildlife.flockLive === 0) wildlife.flockLive = target;
    const live = wildlife.flockLive;
    if (live < 0.02) return;
    const cx = frame.camX + (plan.flockAnchor - frame.camX) * FLOCK_PARALLAX;
    if (!onScreen(frame, cx, 5)) return;
    const cy = skyY(frame, cx, 0.3 + plan.flockHeight * 0.3, Z.flock);
    const bird = shade(
        wildlife.inks.bird,
        fog,
        PALETTE.bird,
        PALETTE.birdNight,
        wildlife.conditions.night,
        0.3 + wildlife.haze
    );
    const rate = FLAP_RATE[plan.biome] ?? 10;
    const span = plan.biome === 'canyon' ? 0.46 : plan.biome === 'ruins' ? 0.56 : 0.5;
    const count = Math.ceil(live);
    for (let index = 0; index < count; index++) {
        const show = Math.min(1, live - index);
        const phase = jitter(index, 2) * TURN;
        const bx = cx + (jitter(index, 0) - 0.5) * 5 + Math.sin(t * 0.45 + phase) * 0.7;
        const by = cy + (jitter(index, 1) - 0.5) * 1.6 + Math.sin(t * 0.7 + phase * 1.3) * 0.35;
        // Glide now and then: the flap amplitude breathes per bird.
        const glide = 0.5 + 0.5 * Math.sin(t * 0.6 + phase);
        const flap = Math.sin(t * rate + phase) * (glide > 0.8 ? 0.25 : 1);
        const size = span * (0.85 + jitter(index, 3) * 0.3) * show;
        put(
            wildlife.birds,
            bx,
            by,
            Z.flock,
            Math.sin(t * 0.5 + phase) * 0.15,
            size,
            size * (0.3 + 0.7 * flap),
            size,
            bird.r,
            bird.g,
            bird.b
        );
    }
}

export function drawPerch(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, x: number) {
    const plan = wildlife.plan,
        flush = wildlife.flush,
        t = wildlife.time;
    const bird = shade(
        wildlife.inks.temp,
        fog,
        PALETTE.bird,
        PALETTE.birdNight,
        wildlife.conditions.night,
        0.12 + wildlife.haze
    );
    const perch = scaled(plan.perch, wildlife.density);
    if (perch > 0 && flush.act !== plan.act && wildlife.dayW > 0.3 && wildlife.stormW < 0.3) {
        if (state.playing && x > plan.perchX - 12) {
            flush.active = true;
            flush.act = plan.act;
            flush.x = plan.perchX;
            flush.y = wildlife.perchGround;
            flush.count = perch;
            flush.start = t;
        } else if (onScreen(frame, plan.perchX, 2)) {
            for (let index = 0; index < perch; index++) {
                const phase = jitter(index + 8, 2) * TURN;
                const hop = Math.pow(Math.max(0, Math.sin(t * 2.3 + phase * 7)), 8) * 0.08;
                put(
                    wildlife.birds,
                    plan.perchX + (index - perch / 2) * 0.34 + jitter(index + 8, 0) * 0.12,
                    wildlife.perchGround + 0.07 + hop,
                    Z.perch,
                    0,
                    0.26,
                    -0.3,
                    0.26,
                    bird.r,
                    bird.g,
                    bird.b
                );
            }
        }
    }
    if (!flush.active) return;
    const age = t - flush.start;
    if (age > FLUSH_SECONDS) {
        flush.active = false;
        return;
    }
    for (let index = 0; index < flush.count; index++) {
        const phase = jitter(index + 8, 2) * TURN,
            delay = jitter(index + 8, 3) * 0.18;
        const a = Math.max(0, age - delay);
        const vx = 3 + jitter(index + 8, 1) * 3,
            vy = 6 + jitter(index + 8, 0) * 2;
        const flap = a > 0 ? Math.sin(t * 16 + phase) : -0.3;
        const size = 0.28 + Math.min(1, a) * 0.08;
        put(
            wildlife.birds,
            flush.x + (index - flush.count / 2) * 0.34 + vx * a,
            flush.y + 0.07 + vy * a - 0.9 * a * a,
            Z.perch - 2.2 * a,
            0.25 * Math.sin(a * 3 + phase),
            size,
            size * (0.3 + 0.7 * flap),
            size,
            bird.r,
            bird.g,
            bird.b
        );
    }
}
