// Framing and movement: what the camera shows, where it looks, how the cube turns. Pure functions.
import { WORLD } from './config.ts';

/** What the camera shows, in world units. */
export interface ViewSize {
    width: number;
    height: number;
}

const IDEAL_WIDTH = 26;
const MIN_WIDTH = 11;
const MIN_HEIGHT = 12;
const MAX_HEIGHT = 17;
// The player stands on the left of the screen: what matters is what comes next.
const LEAD = 0.3;
const LIFT = 0.22;
// The view follows only a part of a jump, so that the ground does not swing.
const VERTICAL_FOLLOW = 0.55;

export const mix = (from: number, to: number, share: number) => from + (to - from) * share;

/** Same course seen on every screen, whatever its number of pixels. */
export function viewSize(pixelWidth: number, pixelHeight: number): ViewSize {
    const aspect = Math.max(pixelWidth, 1) / Math.max(pixelHeight, 1);
    const height = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, IDEAL_WIDTH / aspect));
    const width = height * aspect;
    return width >= MIN_WIDTH ? { width, height } : { width: MIN_WIDTH, height: MIN_WIDTH / aspect };
}

/** Point of the run at the centre of the screen. `lift` moves the ground down when positive. */
export function lookTarget(body: { x: number; y: number; gravityDirection: number }, view: ViewSize, lift = LIFT) {
    const rest = WORLD.groundTop + WORLD.playerSize / 2;
    const side = body.gravityDirection === 1 ? 1 : -0.3;
    return {
        x: body.x + view.width * LEAD,
        y: rest + (body.y - rest) * VERTICAL_FOLLOW + view.height * lift * side,
    };
}

export const smoothCameraAxis = (current: number, target: number, delta: number) =>
    mix(current, target, 1 - Math.pow(0.001, delta));

const FULL_TURN = Math.PI * 2;

/** The cube rolls forward in the air and always ends on its feet. */
export function nextPlayerRotation(rotation: number, grounded: boolean, delta: number) {
    if (!grounded) return rotation - delta * 7.2;
    const upright = Math.round(rotation / FULL_TURN) * FULL_TURN;
    const eased = mix(rotation, upright, Math.min(1, delta * 18));
    return Math.abs(eased - upright) < 0.01 ? upright : eased;
}
