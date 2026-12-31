// The ride, plus what a picture of it needs: the camera, the pose and the trail. The opening is the same for
// everybody: the page holds it already drawn (tools/draw.ts), and the script goes on from this very step.
import aube from '../../../../JeremyEtu/App_Data/levels/journey/aube-des-dunes.json' with { type: 'json' };
import { seededLevel, terrainHeight, terrainSlope } from '../../journey/terrain.ts';
import type { Level } from '../../journey/terrain.ts';
import { RIDER_FOOT, STEP } from '../../journey/world-sequence.ts';
import { TURN } from '../../shared/math.ts';
import { createAutopilot, decide } from './autopilot.ts';
import type { Autopilot } from './autopilot.ts';
import { trailScarf } from './figure.ts';
import { advance, createRide, forecast } from './ride.ts';
import type { Flight, Ride } from './ride.ts';

const SEED = 2027;
/** After the hand-drawn introduction of the level, where the generated dunes begin. */
const START = 250;
/** The opening shows this jump, on its way up. */
const OPENING_JUMP = 3;

export interface Scene {
    readonly ride: Ride;
    readonly pilot: Autopilot;
    /** Where the board has been since the last take-off. */
    trail: [x: number, y: number][];
    flight: Flight;
    /** Height held at the same place of the drawing. */
    camera: number;
    /** Angle of the rider, in radians, positive uphill. */
    tilt: number;
    /** What is left of a fall, in radians. */
    tumble: number;
    crouch: number;
    reach: number;
    readonly scarf: number[];
    time: number;
    /** Which way the rider looks: back, on the way up the page. */
    facing: 1 | -1;
}

export function openScene(): Scene {
    const level = seededLevel(aube, SEED, 'zen') as Level;
    const ride = createRide(level, START);
    const scene: Scene = {
        ride,
        pilot: createAutopilot(),
        trail: [],
        flight: forecast(ride),
        camera: focus(ride),
        tilt: 0,
        tumble: 0,
        crouch: 0,
        reach: 0,
        scarf: [0.1, 0.1, 0.1, 0.1, 0.1],
        time: 0,
        facing: 1,
    };
    while (scene.pilot.jumps < OPENING_JUMP || ride.vy > 7) {
        decide(scene.pilot, ride);
        play(scene);
    }
    return scene;
}

/** One step of the ride. Returns true on the first step of a jump. */
export function play(scene: Scene) {
    const { ride } = scene;
    const airborne = !ride.grounded;
    const leaving = airborne && ride.airTime === 0;
    if (leaving) {
        scene.flight = forecast(ride);
        scene.trail = [[ride.x, ride.y]];
    }
    const turned = ride.rotation;
    advance(ride);
    scene.time += STEP;
    if (airborne) scene.trail.push([ride.x, ride.y]);
    if (airborne && ride.grounded) land(scene, turned);
    settle(scene, ride.grounded ? terrainSlope(ride.level, ride.x) : (ride.vy / ride.speed) * 0.5);
    return leaving;
}

function land(scene: Scene, rotation: number) {
    scene.tumble = Math.atan2(Math.sin(rotation), Math.cos(rotation));
    scene.crouch = 0.75;
}

/** Everything that eases: at a fixed step, so that it is as smooth at 60 Hz as at 144. */
export function settle(scene: Scene, slope: number) {
    const { ride } = scene;
    const ease = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-STEP * rate));
    scene.camera = ease(scene.camera, focus(ride), 2.4);
    scene.tilt = ease(scene.tilt, Math.atan(slope), ride.grounded ? 22 : 5);
    scene.tumble = ease(scene.tumble, 0, ride.recovery > 0 ? 5 : 14);
    scene.crouch = ease(
        scene.crouch,
        ride.grounded && ride.held ? 0.3 + ride.charge * 0.7 : ride.held ? 0.8 : 0.12,
        11
    );
    scene.reach = ease(scene.reach, ride.grounded || ride.held ? 0 : 1, 9);
    trailScarf(scene.scarf, Math.atan2(ride.vy, ride.speed) * 0.7 + 0.08, scene.time, STEP);
}

/** The camera follows the sand more than the jump, which must be seen to rise. */
function focus({ level, x, y }: Ride) {
    const sand = terrainHeight(level, x);
    return sand + (y - RIDER_FOOT - sand) * 0.4;
}

/** Angle of the figure on the page, in degrees, clockwise. */
export const figureAngle = ({ tilt, tumble, ride }: Scene) => (-(tilt + tumble + (ride.rotation % TURN)) * 360) / TURN;
