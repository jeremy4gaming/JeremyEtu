// Horizons in two dimensions: the lower line of a Zen run, without decks, wings or score.
// Every rule comes from the game's own modules; tests/site/ride.test.ts plays both side by side.
import { WIPEOUT_DURATION, classifyLanding } from '../../journey/combo/landing.ts';
import { GRAB_TAP } from '../../journey/features/tuning.ts';
import {
    AIR_SPIN_DELAY,
    AIR_SPIN_RATE,
    CHARGE_RATE,
    COYOTE_TIME,
    DIVE_GRAVITY,
    DIVE_WINDOW,
} from '../../journey/runtime/simulation/constants.ts';
import { terrainHeight, terrainSlope } from '../../journey/terrain.ts';
import type { Level } from '../../journey/terrain.ts';
import {
    CREST_EARLY,
    CREST_LATE,
    FACE_LOOKBACK,
    PERFECT_SPEED,
    ZEN_FLOW,
    airGravity,
    isCrestRelease,
    landingSpeed,
    launchAheadSlope,
    launchSpeed,
    launchVelocity,
    nextTravelSpeed,
    RIDER_FOOT,
    STEP,
} from '../../journey/world-sequence.ts';
import type { TravelProfile } from '../../journey/world-sequence.ts';
import { TURN } from '../../shared/math.ts';

const START_SPEED = 8;
/** The Zen mode of the game, slower at most: a jump at its full 32 m/s would be longer than the drawing. */
export const SHEET_FLOW: Readonly<TravelProfile> = Object.freeze({ ...ZEN_FLOW, cap: 18 });

type Landing = ReturnType<typeof classifyLanding>;

export interface Ride {
    readonly level: Level;
    readonly profile: Readonly<TravelProfile>;
    x: number;
    /** Centre of the rider, `RIDER_FOOT` above the sand on the ground. */
    y: number;
    vy: number;
    speed: number;
    /** Share of a full jump, from 0 to 1. */
    charge: number;
    held: boolean;
    holdTime: number;
    grounded: boolean;
    coyote: number;
    airTime: number;
    rotation: number;
    /** Radians turned since the take-off. */
    turned: number;
    spin: -1 | 0 | 1;
    /** What a press does in the air: a turn, or a dive when the sand is too close to finish one. */
    diving: boolean;
    /** Seconds left before a rider who fell can jump again. */
    recovery: number;
    /** How the last jump ended. */
    landing: Landing | null;
}

export function createRide(level: Level, x: number, profile = SHEET_FLOW): Ride {
    return {
        level,
        profile,
        x,
        y: terrainHeight(level, x) + RIDER_FOOT,
        vy: 0,
        speed: START_SPEED,
        charge: 0,
        held: false,
        holdTime: 0,
        grounded: true,
        coyote: COYOTE_TIME,
        airTime: 0,
        rotation: 0,
        turned: 0,
        spin: 0,
        diving: false,
        recovery: 0,
        landing: null,
    };
}

/** Is the crest right under the board? A release now is « parfait » and leaves faster and higher. */
export const onCrest = ({ level, x, speed }: Ride) =>
    isCrestRelease(terrainSlope(level, x - speed * CREST_LATE), terrainSlope(level, x + speed * CREST_EARLY));

export function press(ride: Ride) {
    if (ride.held) return;
    ride.held = true;
    ride.holdTime = 0;
    ride.diving = !ride.grounded && timeToGround(ride) < DIVE_WINDOW;
}

/** Letting go on the sand is the jump. */
export function release(ride: Ride) {
    if (ride.held && ride.recovery === 0 && (ride.grounded || ride.coyote > 0)) jump(ride);
    cancel(ride);
}

/** Drops the press without a jump: the finger started to scroll, or the page lost the focus. */
export function cancel(ride: Ride) {
    ride.held = false;
    ride.holdTime = 0;
    ride.diving = false;
    ride.charge = 0;
}

function jump(ride: Ride) {
    const { level, x, speed, charge } = ride;
    const { cap } = ride.profile;
    const slopeAt = (at: number) => terrainSlope(level, at);
    const launch = launchSpeed(speed, charge, cap);
    const slope = slopeAt(x);
    const back = speed * FACE_LOOKBACK;
    const face = Math.max(0, slope, slopeAt(x - back * 0.5), slopeAt(x - back));
    const perfect = onCrest(ride);
    ride.vy = launchVelocity(speed, slope, charge, launchAheadSlope(slopeAt, x, launch), face, perfect);
    ride.speed = perfect ? Math.max(launch, Math.min(cap, launch + PERFECT_SPEED)) : launch;
    ride.grounded = false;
    ride.coyote = 0;
    ride.airTime = 0;
    ride.rotation = 0;
    ride.turned = 0;
    ride.spin = 0;
    ride.landing = null;
}

/** One step of 1/120 s, whatever the refresh rate of the screen. */
export function advance(ride: Ride) {
    ride.recovery = Math.max(0, ride.recovery - STEP);
    if (ride.held) ride.holdTime += STEP;
    const slope = ride.grounded ? terrainSlope(ride.level, ride.x) : 0;
    if (ride.grounded) {
        ride.coyote = COYOTE_TIME;
        if (ride.held) ride.charge = Math.min(1, ride.charge + STEP * CHARGE_RATE);
    } else {
        ride.coyote = Math.max(0, ride.coyote - STEP);
        ride.airTime += STEP;
    }
    const pumping = ride.grounded && ride.held && ride.recovery === 0;
    ride.speed = nextTravelSpeed(ride.speed, slope, ride.grounded, STEP, pumping, ride.profile);
    ride.x += ride.speed * STEP;
    if (ride.grounded) ride.y = terrainHeight(ride.level, ride.x) + RIDER_FOOT;
    else fly(ride);
}

function fly(ride: Ride) {
    const dive = ride.diving && ride.holdTime > GRAB_TAP ? DIVE_GRAVITY : 1;
    ride.vy -= airGravity(ride.speed) * dive * STEP;
    ride.y += ride.vy * STEP;
    if (ride.held && !ride.diving && ride.airTime > AIR_SPIN_DELAY) {
        // Rising, the rider turns forward; past the top of the jump, backward.
        ride.spin ||= ride.vy > 0 ? -1 : 1;
        ride.rotation += ride.spin * AIR_SPIN_RATE * STEP;
        ride.turned += AIR_SPIN_RATE * STEP;
    }
    const ground = terrainHeight(ride.level, ride.x) + RIDER_FOOT;
    if (ride.y <= ground) land(ride, ground);
}

function land(ride: Ride, ground: number) {
    const turns = Math.floor((ride.turned + 0.5) / TURN);
    const alignment = Math.abs(Math.atan2(Math.sin(ride.rotation), Math.cos(ride.rotation)));
    const fall = ride.vy;
    ride.landing = classifyLanding(turns, alignment);
    ride.y = ground;
    ride.vy = 0;
    ride.grounded = true;
    ride.diving = false;
    if (ride.landing === 'wipeout') {
        ride.recovery = WIPEOUT_DURATION;
        cancel(ride);
    }
    if (ride.landing === 'clean') ride.speed = Math.max(ride.speed, Math.min(ride.profile.cap, ride.speed + 2));
    if (ride.landing === 'clean' || ride.landing === 'ordinary') {
        ride.speed = landingSpeed(ride.speed, fall, terrainSlope(ride.level, ride.x), ride.profile);
    }
    ride.rotation = 0;
    ride.charge = 0;
}

export interface Flight {
    /** Centre of the rider every 1/30 s, from now to the landing. */
    readonly points: readonly (readonly [x: number, y: number])[];
    readonly top: readonly [x: number, y: number];
}

/** The rest of the jump. The same steps give the same arc: it is known as soon as the board leaves the sand. */
export function forecast(ride: Ride, seconds = 8): Flight {
    const ghost = { ...ride };
    const points: [number, number][] = [[ghost.x, ghost.y]];
    let top: [number, number] = [ghost.x, ghost.y];
    for (let step = 1; step <= seconds / STEP; step++) {
        advance(ghost);
        if (ghost.y > top[1]) top = [ghost.x, ghost.y];
        if (step % 4 === 0 || ghost.grounded) points.push([ghost.x, ghost.y]);
        if (ghost.grounded) break;
    }
    return { points, top };
}

function timeToGround(ride: Ride) {
    const ghost = { ...ride, held: false };
    let time = 0;
    while (!ghost.grounded && time < DIVE_WINDOW) {
        advance(ghost);
        time += STEP;
    }
    return time;
}
