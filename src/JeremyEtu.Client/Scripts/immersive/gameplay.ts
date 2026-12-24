// The rules of a run. It is played by steps of the same length, so it only depends on the steps at which the cube
// jumps: same course and same jumps, same end on every screen. The server plays it again before it keeps a score
// (Features/Immersive/RaceReplay.cs), with the same operations in the same order: change both together.
import { WORLD } from './config.ts';
import { intersects, parsePayload, readPayloadNumber, type Bounds } from './util.ts';

/** Seconds. A screen shows what lies between two steps (runtime/gameplay.ts). */
export const STEP = 1 / 120;

export interface Physics {
    x: number;
    y: number;
    size: number;
    speed: number;
    velocityY: number;
    /** 1, or -1 after a portal that turns the world over. */
    gravityDirection: number;
    grounded: boolean;
    /** Pads, rings, portals and coins already touched: each one works once. */
    used: Set<string>;
}

export interface ObjectData {
    id: string;
    type: string;
    color?: string;
    solid?: boolean;
    payload?: string | null;
}

/** An object of the course, as the rules see it. */
export interface RaceObject {
    data: ObjectData;
    bounds: Bounds;
}

// A cube that clips the edge of a block by less than this still lands on it.
const CORNER_FORGIVENESS = 0.3;
// Outside of these heights, the cube fell in a pit or flew away.
const LOWEST = -15;
const HIGHEST = 20;

export const createPhysics = (): Physics => ({
    x: WORLD.startX,
    y: WORLD.groundTop + WORLD.playerSize / 2,
    size: WORLD.playerSize,
    speed: WORLD.runSpeed,
    velocityY: 0,
    gravityDirection: 1,
    grounded: true,
    used: new Set(),
});

/** Only from the ground. */
export function jump(physics: Physics) {
    if (!physics.grounded) return false;
    physics.velocityY = WORLD.baseJump * physics.gravityDirection;
    physics.grounded = false;
    return true;
}

/** Plays one step: gravity, movement, blocks, then what the cube touches. False when it crashes. */
export function stepRun<T extends RaceObject>(
    physics: Physics,
    objects: readonly T[],
    touched?: (object: T) => void,
    seconds = STEP
): boolean {
    const previousY = physics.y;
    physics.velocityY += WORLD.gravity * physics.gravityDirection * seconds;
    physics.x += physics.speed * seconds;
    physics.y += physics.velocityY * seconds;
    physics.grounded = false;
    if (!collide(physics, objects, previousY)) return false;
    touch(physics, objects, touched);
    return physics.y > LOWEST && physics.y < HIGHEST;
}

const boundsOf = ({ x, y, size }: Physics): Bounds => ({
    left: x - size / 2,
    right: x + size / 2,
    bottom: y - size / 2,
    top: y + size / 2,
});

function collide(physics: Physics, objects: readonly RaceObject[], previousY: number) {
    const cube = boundsOf(physics);
    for (const { data, bounds } of objects) {
        if (!intersects(cube, bounds)) continue;
        if (data.type === 'Spike' || data.type === 'Saw') return false;
        if (data.type === 'Block' && data.solid !== false && !meetBlock(physics, cube, bounds, previousY)) return false;
    }
    return true;
}

/** Lands on the block or bumps its head against it. False when the cube hits its side. */
function meetBlock(physics: Physics, cube: Bounds, block: Bounds, previousY: number) {
    const half = physics.size / 2;
    const upright = physics.gravityDirection === 1;
    const overlap = Math.min(cube.right, block.right) - Math.max(cube.left, block.left);
    // How deep the feet are in the block, and how deep the head is.
    const feetDepth = upright ? block.top - cube.bottom : cube.top - block.bottom;
    const headDepth = upright ? cube.top - block.bottom : block.top - cube.bottom;
    const cameFromAbove = upright ? previousY - half >= block.top - 0.15 : previousY + half <= block.bottom + 0.15;
    const falling = physics.velocityY * physics.gravityDirection <= 0;

    if (falling && (cameFromAbove || feetDepth <= CORNER_FORGIVENESS)) {
        physics.y = upright ? block.top + half : block.bottom - half;
        physics.velocityY = 0;
        physics.grounded = true;
        return true;
    }
    if (!falling && headDepth < overlap) {
        // The head touches the underside: the jump stops there, the run goes on below.
        physics.y = upright ? block.bottom - half : block.top + half;
        physics.velocityY = 0;
        return true;
    }
    return false;
}

function touch<T extends RaceObject>(physics: Physics, objects: readonly T[], touched?: (object: T) => void) {
    const cube = boundsOf(physics);
    for (const object of objects) {
        const { data, bounds } = object;
        if (physics.used.has(data.id) || !intersects(cube, bounds) || !act(physics, data)) continue;
        physics.used.add(data.id);
        touched?.(object);
    }
}

/** False for the objects that do nothing when the cube touches them. */
function act(physics: Physics, { type, payload }: ObjectData) {
    switch (type) {
        case 'Pad':
            physics.velocityY = readPayloadNumber(payload, 'boost', WORLD.baseJump + 3) * physics.gravityDirection;
            return true;
        case 'Ring':
            physics.velocityY = readPayloadNumber(payload, 'boost', WORLD.baseJump + 2) * physics.gravityDirection;
            return true;
        case 'Portal':
            crossPortal(physics, payload);
            return true;
        default:
            return type === 'Coin';
    }
}

function crossPortal(physics: Physics, payload: string | null | undefined) {
    const { portalType, speed, size } = parsePayload(payload);
    if (portalType === 'Speed') physics.speed = Number(speed) || WORLD.runSpeed * 1.35;
    else if (portalType === 'Size') physics.size = Number(size) || 0.8;
    else {
        physics.gravityDirection *= -1;
        physics.velocityY = 0;
    }
}

export interface Course<T extends RaceObject = RaceObject> {
    objects: readonly T[];
    length: number;
}

/** A whole run from its jumps only: `each` sees the cube at every step. */
export function playRun({ objects, length }: Course, jumps: readonly number[], each?: (physics: Physics) => void) {
    const physics = createPhysics();
    let next = 0;
    let step = 0;
    let alive = true;
    each?.(physics);
    for (; alive && physics.x < length; step += 1) {
        if (jumps[next] === step) {
            jump(physics);
            next += 1;
        }
        alive = stepRun(physics, objects);
        each?.(physics);
    }
    return { physics, steps: step, finished: alive };
}
