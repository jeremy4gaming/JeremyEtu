// The rules of a run. They count in beats, never in seconds: a jump lasts one beat, whatever the tempo of the song. A run
// is played by steps of the same length, so it only depends on the steps at which the button moves: same course and same
// button, same end on every screen. The server plays it again before it keeps a score (Features/Immersive/RaceReplay.cs),
// with the same operations in the same order: change both together.
import { WORLD } from './config.ts';
import { intersects, type Bounds } from './bounds.ts';

export const STEPS_PER_BEAT = 60;
/** Beats. A screen shows what lies between two steps (motion.ts). */
const STEP = 1 / STEPS_PER_BEAT;

/**
 * - `Cube`: jumps from the ground, and in the air on a ring.
 * - `Ship`: climbs as long as the button is held.
 * - `Ball`: goes from the floor to the ceiling and back.
 * - `Dart`: always flies at an angle, up while the button is held.
 * - `Saucer`: hops in the air, as often as it likes.
 * - `Bolt`: goes at once to the surface over its head.
 */
export type Mode = 'Cube' | 'Ship' | 'Ball' | 'Dart' | 'Saucer' | 'Bolt';

export interface Physics {
    x: number;
    y: number;
    size: number;
    speed: number;
    velocityY: number;
    /** 1, or -1 once the world is upside down. */
    gravityDirection: number;
    grounded: boolean;
    mode: Mode;
    /** The button is down. */
    held: boolean;
    /** Steps during which the last press still waits for something to do; 0 = nothing left to answer. */
    asked: number;
    /** Pads, rings, portals and coins already used: each one works once. */
    used: Set<RaceObject>;
}

/**
 * What is on a course. `value` is the speed that a pad or a ring throws at, away from the feet; the speed, the size or
 * the direction of gravity that a portal gives; or the number of a big coin. A gravity pad and a gravity ring turn the
 * world over first: below 0, they throw towards the new ground.
 */
export type ObjectData =
    | { type: 'Ground' | 'Ceiling' | 'Block' | 'Spike' | 'Stalactite' | 'Saw' | 'Coin' }
    | { type: `${Mode}Portal` }
    | { type: 'Pad' | 'Ring' | 'GravityPad' | 'GravityRing'; value: number }
    | { type: 'SpeedPortal' | 'SizePortal' | 'GravityPortal' | 'BigCoin'; value: number };
export type ObjectType = ObjectData['type'];

/** An object of the course, as the rules see it. */
export interface RaceObject {
    data: ObjectData;
    bounds: Bounds;
}

/** Share of its size that a vehicle can be hit on. */
const BODY: Readonly<Record<Mode, number>> = { Cube: 1, Ship: 0.8, Ball: 1, Dart: 0.4, Saucer: 0.8, Bolt: 1 };
/** A press a little too early still counts: a quarter of a beat. */
const PATIENCE = STEPS_PER_BEAT / 4;
// A vehicle that clips the edge of a block by less than this slides over it.
const CORNER_FORGIVENESS = 0.3;
// Outside of these heights, the vehicle has left the course.
const LOWEST = -12;
const HIGHEST = 40;

export const createPhysics = (): Physics => ({
    x: 0,
    y: WORLD.cube / 2,
    size: WORLD.cube,
    speed: WORLD.speed,
    velocityY: 0,
    gravityDirection: 1,
    grounded: true,
    mode: 'Cube',
    held: false,
    asked: 0,
    used: new Set(),
});

/** To try something else from the same place. */
export const copyPhysics = (physics: Physics): Physics => ({ ...physics, used: new Set(physics.used) });

export function moveButton(physics: Physics) {
    physics.held = !physics.held;
    if (physics.held) physics.asked = PATIENCE;
}

/** Plays one step: the button, the movement, the blocks, then what the vehicle touches. False when it crashes. */
export function stepRun<T extends RaceObject>(
    physics: Physics,
    objects: readonly T[],
    touched?: (object: T) => void,
    beats = STEP
): boolean {
    steer(physics, objects, beats, touched);
    if (!physics.held && physics.asked > 0) physics.asked -= 1;
    const previousY = physics.y;
    physics.x += physics.speed * beats;
    physics.y += physics.velocityY * beats;
    physics.grounded = false;
    if (!collide(physics, objects, previousY)) return false;
    touch(physics, objects, touched);
    return physics.y > LOWEST && physics.y < HIGHEST;
}

/** What the button and gravity do to the speed. Half the size is twice the gravity: everything goes twice as fast. */
function steer<T extends RaceObject>(
    physics: Physics,
    objects: readonly T[],
    beats: number,
    touched?: (object: T) => void
) {
    const weight = (WORLD.gravity / physics.size) * beats;
    switch (physics.mode) {
        case 'Ship':
        case 'Dart':
        case 'Saucer':
            fly(physics, weight);
            physics.asked = 0;
            return;
        default:
            if (physics.grounded) leave(physics, objects);
            else if (physics.asked > 0) takeRing(physics, objects, touched);
            physics.velocityY -= weight * physics.gravityDirection;
    }
}

/** What flies answers wherever it is. */
function fly(physics: Physics, weight: number) {
    const { mode, held, asked, speed, gravityDirection } = physics;
    if (mode === 'Ship') {
        const push = (held ? weight : -weight) * WORLD.wings;
        const climb = physics.velocityY + push * gravityDirection;
        physics.velocityY = Math.min(WORLD.shipSpeed, Math.max(-WORLD.shipSpeed, climb));
    } else if (mode === 'Dart') {
        physics.velocityY = (held ? speed : -speed) * gravityDirection;
    } else {
        if (asked > 0) physics.velocityY = WORLD.hop * gravityDirection;
        physics.velocityY -= weight * WORLD.float * gravityDirection;
    }
}

/** A press on a surface leaves it. A cube jumps again as long as the button is held; the others wait for a new press. */
function leave(physics: Physics, objects: readonly RaceObject[]) {
    const { mode, held, asked } = physics;
    if (asked === 0 && !(held && mode === 'Cube')) return;
    if (mode === 'Cube') physics.velocityY = WORLD.jump * physics.gravityDirection;
    else if (mode === 'Ball') physics.gravityDirection *= -1;
    else strike(physics, objects);
    physics.asked = 0;
}

/** What can be hit of the vehicle. */
export function boundsOf({ x, y, size, mode }: Physics): Bounds {
    const half = (size * BODY[mode]) / 2;
    return { left: x - half, right: x + half, bottom: y - half, top: y + half };
}

/** Up at once to the closest surface over the head: its spikes hurt as usual. Nothing happens under the open sky. */
function strike(physics: Physics, objects: readonly RaceObject[]) {
    const { left, right, bottom, top } = boundsOf(physics);
    const upright = physics.gravityDirection === 1;
    const half = (top - bottom) / 2;
    let nearest = Number.POSITIVE_INFINITY;
    for (const { data, bounds } of objects) {
        const solid = data.type === 'Ground' || data.type === 'Ceiling' || data.type === 'Block';
        if (!solid || bounds.left >= right || bounds.right <= left) continue;
        const above = upright ? bounds.bottom - top : bottom - bounds.top;
        if (above >= 0 && above < nearest) nearest = above;
    }
    if (nearest === Number.POSITIVE_INFINITY) return;
    physics.y = upright ? top + nearest - half : bottom - nearest + half;
    physics.velocityY = 0;
    physics.gravityDirection *= -1;
}

/** A press in the air throws the cube off the ring that it is on. */
function takeRing<T extends RaceObject>(physics: Physics, objects: readonly T[], touched?: (object: T) => void) {
    const cube = boundsOf(physics);
    for (const object of objects) {
        const { data, bounds } = object;
        if (data.type !== 'Ring' && data.type !== 'GravityRing') continue;
        if (physics.used.has(object) || !intersects(cube, bounds)) continue;
        if (data.type === 'GravityRing') physics.gravityDirection *= -1;
        physics.velocityY = data.value * physics.gravityDirection;
        physics.asked = 0;
        physics.used.add(object);
        touched?.(object);
        return;
    }
}

function collide(physics: Physics, objects: readonly RaceObject[], previousY: number) {
    const body = boundsOf(physics);
    for (const { data, bounds } of objects) {
        if (!intersects(body, bounds)) continue;
        switch (data.type) {
            case 'Spike':
            case 'Stalactite':
            case 'Saw':
                return false;
            case 'Ground':
            case 'Ceiling':
            case 'Block':
                if (!meetBlock(physics, body, bounds, previousY)) return false;
        }
    }
    return true;
}

/** Lands on the block or bumps its head against it. False when the vehicle hits its side. */
function meetBlock(physics: Physics, body: Bounds, block: Bounds, previousY: number) {
    const half = (body.top - body.bottom) / 2;
    const upright = physics.gravityDirection === 1;
    const flies = physics.mode === 'Ship' || physics.mode === 'Dart';
    const overlap = Math.min(body.right, block.right) - Math.max(body.left, block.left);
    // How deep the feet are in the block, and how deep the head is.
    const feetDepth = upright ? block.top - body.bottom : body.top - block.bottom;
    const headDepth = upright ? body.top - block.bottom : block.top - body.bottom;
    const cameFromAbove = upright ? previousY - half >= block.top - 0.15 : previousY + half <= block.bottom + 0.15;
    const falling = physics.velocityY * physics.gravityDirection <= 0;

    if (cameFromAbove || feetDepth <= CORNER_FORGIVENESS) {
        // A cube that is still climbing goes past the edge without a stop.
        if (!falling && !flies) return true;
        physics.y = upright ? block.top + half : block.bottom - half;
        physics.velocityY = 0;
        physics.grounded = true;
        return true;
    }
    if (headDepth <= CORNER_FORGIVENESS || (!falling && headDepth < overlap)) {
        // The head touches the underside: the climb stops there, the run goes on below.
        physics.y = upright ? block.bottom - half : block.top + half;
        physics.velocityY = 0;
        return true;
    }
    return false;
}

/** What the vehicle is on changes it. */
export function touch<T extends RaceObject>(physics: Physics, objects: readonly T[], touched?: (object: T) => void) {
    const body = boundsOf(physics);
    for (const object of objects) {
        if (physics.used.has(object) || !intersects(body, object.bounds) || !act(physics, object.data)) continue;
        physics.used.add(object);
        touched?.(object);
    }
}

/** False for the objects that do nothing when the vehicle touches them. */
function act(physics: Physics, data: ObjectData) {
    switch (data.type) {
        case 'Pad':
        case 'GravityPad':
            if (data.type === 'GravityPad') physics.gravityDirection *= -1;
            physics.velocityY = data.value * physics.gravityDirection;
            physics.grounded = false;
            return true;
        case 'SpeedPortal':
            physics.speed = data.value;
            return true;
        case 'SizePortal':
            // The feet stay where they are.
            physics.y += ((data.value - physics.size) / 2) * physics.gravityDirection;
            physics.size = data.value;
            return true;
        case 'GravityPortal':
            if (physics.gravityDirection === data.value) return true;
            physics.gravityDirection = data.value;
            physics.velocityY /= 2;
            physics.grounded = false;
            return true;
        case 'CubePortal':
        case 'ShipPortal':
        case 'BallPortal':
        case 'DartPortal':
        case 'SaucerPortal':
        case 'BoltPortal':
            ride(physics, MODES[data.type]);
            return true;
        default:
            return data.type === 'Coin' || data.type === 'BigCoin';
    }
}

function ride(physics: Physics, mode: Mode) {
    if (physics.mode !== mode) physics.velocityY /= 2;
    physics.mode = mode;
}

/** What each portal turns the vehicle into. */
export const MODES: Readonly<Record<`${Mode}Portal`, Mode>> = {
    CubePortal: 'Cube',
    ShipPortal: 'Ship',
    BallPortal: 'Ball',
    DartPortal: 'Dart',
    SaucerPortal: 'Saucer',
    BoltPortal: 'Bolt',
};

export interface Course<T extends RaceObject = RaceObject> {
    objects: readonly T[];
    /** Where the finish line is. */
    length: number;
    /** The objects that a vehicle at this distance can touch, in the order of the course. */
    around: (x: number) => readonly T[];
}

/** A course is looked at by stretches of this length. */
const STRETCH = 8;
/** Beyond each end of a stretch: more than half a vehicle and one step. */
const MARGIN = 2;

export function openCourse<T extends RaceObject>(objects: readonly T[], length: number): Course<T> {
    const stretches = Array.from({ length: Math.ceil(length / STRETCH) + 1 }, (_, index) => {
        const left = index * STRETCH - MARGIN;
        const right = (index + 1) * STRETCH + MARGIN;
        return objects.filter(({ bounds }) => bounds.right > left && bounds.left < right);
    });
    return { objects, length, around: (x) => stretches[Math.floor(x / STRETCH)] ?? [] };
}

/**
 * A whole run from its button only: `button` holds the steps at which it goes down, then up, in turn. `each` sees the
 * vehicle at every step.
 */
export function playRun({ around, length }: Course, button: readonly number[], each?: (physics: Physics) => void) {
    const physics = createPhysics();
    let next = 0;
    let step = 0;
    let alive = true;
    each?.(physics);
    for (; alive && physics.x < length; step += 1) {
        for (; button[next] === step; next += 1) moveButton(physics);
        alive = stepRun(physics, around(physics.x));
        each?.(physics);
    }
    return { physics, steps: step, finished: alive };
}
