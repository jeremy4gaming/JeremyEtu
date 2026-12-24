import * as THREE from 'three/webgpu';
import { required } from '../../../shared/required.ts';
import { ACT_LENGTH, SKYWAY_START, SPEED_CAP, forkAt, STEP } from '../../world-sequence.ts';
import {
    AIR_FRAME_CLEARANCE,
    AIR_FRAME_TOP,
    AIR_GROUND,
    AIR_MIN_PX_PER_UNIT,
    AIR_OVERSHOOT,
    AIR_TOP,
    FRAME_PROFILES,
    KICK_OMEGA,
    LOOK_AHEAD_SECONDS,
    LOOK_MARGIN,
    PITCH_COS,
    SPEED_FILTER,
    SPEED_LEAN_MAX,
    TITLE_DRIFT,
    VIEW_OVERSHOOT,
    ZOOM_RATES,
} from './tuning.ts';
import type { CameraFrame, CourseSource, FrameProfile, Vec2 } from './types.ts';
import type { JourneyState } from '../state.ts';

// 0 away from forks, 1 while the upper-route ramp is the next decision
// (from 30 u before the fork until the ramp has been committed to).
// With a course (level / sequence) the act's own fork is used — forks
// move per act and some acts have none (0); without one, the historical 62.
export function forkLook(x: number, source: CourseSource = null) {
    let relative;
    if (source) {
        const fork = forkAt(source, x);
        if (!fork) return 0;
        relative = x - fork.start;
    } else {
        relative = (((x % ACT_LENGTH) + ACT_LENGTH) % ACT_LENGTH) - SKYWAY_START;
    }
    const rise = THREE.MathUtils.smoothstep(relative, -36, -24);
    const fall = 1 - THREE.MathUtils.smoothstep(relative, 6, 18);
    return Math.min(rise, fall);
}

// Drift offset (world units) at time t (seconds); pure, for tests and tuning.
export function titleDrift(t: number, out: Vec2 = { x: 0, y: 0 }) {
    out.x = TITLE_DRIFT.ax * Math.sin((2 * Math.PI * t) / TITLE_DRIFT.periodX);
    out.y = TITLE_DRIFT.ay * Math.sin((2 * Math.PI * t) / TITLE_DRIFT.periodY + 1.3);
    return out;
}

// One brief, spatial framing beat around each biome's existing landmark;
// gone before the first fork and independent of frame rate or run duration.
export function vistaLift(x: number) {
    if (x < 8 || x > 30) return 0;
    return 0.6 * Math.min(1, (x - 8) / 8, (30 - x) / 8);
}

// Rider x fraction at a (filtered) speed: the profile's, eased left by up to
// SPEED_LEAN_MAX toward the cap, never past the band's left edge.
export function speedFraction(profile: FrameProfile, speed: number) {
    const t = THREE.MathUtils.smoothstep(speed, 8, SPEED_CAP);
    return Math.max(required(profile.band[0], 'band[0]') + 0.005, profile.x - SPEED_LEAN_MAX * t);
}

// Rider x fraction for the follow: the speed lean, the fork look (forkX) and,
// once the look-ahead need exceeds the widest view (`maxHeight`), a further
// lean toward the band's left edge so as much route as possible shows ahead.
export function leadFraction(
    profile: FrameProfile,
    frame: Pick<CameraFrame, 'speedHold' | 'look'>,
    lookSpeed: number,
    aspect: number,
    maxHeight: number
) {
    const lean = Math.min(
        speedFraction(profile, frame.speedHold),
        profile.x + (profile.forkX - profile.x) * frame.look
    );
    const reach = 1 - (Math.max(0, lookSpeed) * LOOK_AHEAD_SECONDS + LOOK_MARGIN) / Math.max(1e-6, maxHeight * aspect);
    return Math.min(lean, Math.max(required(profile.band[0], 'band[0]') + 0.005, reach));
}

// Low-pass + backlash speed filter (in place on frame.speed / frame.speedHold).
// Returns the look speed: the hold's upper edge (never under a steady speed).
export function filterSpeed(
    frame: { speed: number; speedHold: number },
    speed: number,
    dt: number,
    filter: { rise: number; fall: number; hysteresis: number } = SPEED_FILTER
) {
    const rate = speed > frame.speed ? filter.rise : filter.fall;
    frame.speed += (speed - frame.speed) * (1 - Math.exp(-rate * dt));
    frame.speedHold = Math.max(
        frame.speed - filter.hysteresis,
        Math.min(frame.speed + filter.hysteresis, frame.speedHold)
    );
    return frame.speedHold + filter.hysteresis;
}

// View height (u) that shows `seconds` of route at `speed` ahead of a rider
// at x-fraction `fraction`, for a viewport `aspect` (width / height).
export function lookAheadViewHeight(
    speed: number,
    fraction: number,
    aspect: number,
    seconds: number = LOOK_AHEAD_SECONDS
) {
    return (Math.max(0, speed) * seconds + LOOK_MARGIN) / (Math.max(0.05, 1 - fraction) * Math.max(aspect, 0.05));
}

// View height (u) that frames a rider at world y `riderY` at fraction `top`
// and ground `groundY` at fraction `bottom` from the top.
export function airViewHeight(riderY: number, groundY: number, top: number = AIR_TOP, bottom: number = AIR_GROUND) {
    return Math.max(0, riderY - groundY) / Math.max(0.05, (bottom - top) * PITCH_COS);
}

// Upper limit of the view that a jump needs, or the threshold where the rider stays readable.
export function airViewCap(bounds: { max: number }, stageHeight: number = Infinity) {
    return Math.max(
        bounds.max * VIEW_OVERSHOOT,
        Math.min(bounds.max * AIR_OVERSHOOT, stageHeight / AIR_MIN_PX_PER_UNIT)
    );
}

// Eases the view height toward the target: out fast in the air, out slowly on
// speed, in slowly and only once grounded (never in the air). Pure.
export function stepViewHeight(
    current: number,
    target: number,
    dt: number,
    airborne: boolean,
    rates: { out: number; air: number; in: number } = ZOOM_RATES
) {
    if (!(current > 0)) return target;
    const rate = target > current ? (airborne ? rates.air : rates.out) : airborne ? 0 : rates.in;
    return current + (target - current) * (1 - Math.exp(-rate * dt));
}

// Shake offset (u) at time t for amplitude a: two incommensurate sines per axis.
export function shakeOffset(t: number, amplitude: number, out: Vec2 = { x: 0, y: 0 }) {
    const tau = 2 * Math.PI;
    out.x = amplitude * (0.6 * Math.sin(tau * 7.3 * t) + 0.4 * Math.sin(tau * 11.9 * t + 1.7));
    out.y = amplitude * (0.6 * Math.sin(tau * 9.1 * t + 0.5) + 0.4 * Math.sin(tau * 13.7 * t + 2.9));
    return out;
}

// Landing-kick severity 0..1 from the fall speed and air time of a touchdown.
export function kickSeverity(fallVy: number, airTime: number) {
    return Math.max(THREE.MathUtils.smoothstep(-fallVy, 12, 26), THREE.MathUtils.smoothstep(airTime, 1, 2.4));
}

// Critically damped kick spring (in place), sub-stepped for stability.
export function stepKick(frame: { kick: number; kickV: number }, dt: number) {
    let left = dt;
    while (left > 1e-6) {
        const h = Math.min(left, STEP);
        frame.kickV += (-KICK_OMEGA * KICK_OMEGA * frame.kick - 2 * KICK_OMEGA * frame.kickV) * h;
        frame.kick += frame.kickV * h;
        left -= h;
    }
    if (Math.abs(frame.kick) < 1e-4 && Math.abs(frame.kickV) < 1e-3) {
        frame.kick = 0;
        frame.kickV = 0;
    }
}

export function smootherstep(t: number) {
    const k = Math.max(0, Math.min(1, t));
    return k * k * k * (k * (k * 6 - 15) + 10);
}

// Rider y fraction for the follow: the profile's, eased toward the top of the
// band while the rider is high above the ground (big Flow airs). Allocation-free.
export function airFraming(state: JourneyState, profile: FrameProfile = FRAME_PROFILES.desktop) {
    if (state.grounded || !state.track) return profile.y;
    const clearance = state.y - state.track.terrainHeight(state.x);
    const t = THREE.MathUtils.smoothstep(
        clearance,
        required(AIR_FRAME_CLEARANCE[0], 'AIR_FRAME_CLEARANCE[0]'),
        required(AIR_FRAME_CLEARANCE[1], 'AIR_FRAME_CLEARANCE[1]')
    );
    return THREE.MathUtils.lerp(profile.y, required(profile.band[2], 'band[2]') - AIR_FRAME_TOP, t);
}
