// How a robot learns a course: it plays it, with the physics of the player, until a run reaches the end. It only moves
// the button on a quarter of a beat: a course that it finishes can be played in rhythm.
import { STEPS_PER_BEAT, copyPhysics, createPhysics, moveButton, stepRun } from './gameplay.ts';
import type { Course, ObjectType, Physics, RaceObject } from './gameplay.ts';

export interface RobotPlan {
    course: Course;
    /** Beats: how long before an obstacle the robot moves. A careful one moves early. */
    reach: number;
    /** Share of the course after which the robot lets go of the button and crashes; 1 = it tries to finish. */
    giveUpAt?: number;
    /** Every try, the last one included: the way of the vehicle since the choice that started it. */
    onTry?: (way: readonly Point[], run: Readonly<Run>) => void;
}

export type Point = readonly [x: number, y: number];

/** A run under way, with everything it takes to go on from there. */
interface Run {
    physics: Physics;
    step: number;
    button: number[];
    alive: boolean;
}

/** A place to go on from, and what the button does first. */
interface Choice {
    run: Run;
    held: boolean;
}

const STEPS_PER_CHOICE = STEPS_PER_BEAT / 4;
// After this many tries, the robot keeps the best run found so far.
const MAX_TRIES = 10_000;

const startRun = (): Run => ({ physics: createPhysics(), step: 0, button: [], alive: true });
const copyOf = ({ physics, step, button, alive }: Run): Run => ({
    physics: copyPhysics(physics),
    step,
    button: [...button],
    alive,
});

/** Two runs at the same place on the same step have the same future. */
const placeOf = ({ physics: { x, y, velocityY, gravityDirection }, step }: Run) =>
    [step, Math.round(x * 4), Math.round(y * 10), Math.round(velocityY * 2), gravityDirection].join('|');

const SOLID: readonly ObjectType[] = ['Ground', 'Ceiling', 'Block'];
const HURTS: readonly ObjectType[] = ['Spike', 'Stalactite', 'Saw'];
const flies = ({ mode }: Physics) => mode === 'Ship' || mode === 'Dart';

/** Whether something is to be jumped over: an obstacle, a wall or the edge of a hole. */
function isStopped({ x, y, size, speed, gravityDirection }: Physics, objects: readonly RaceObject[], reach: number) {
    const front = x + size / 2;
    const feet = y - (size / 2) * gravityDirection;
    let supported = false;
    for (const { data, bounds } of objects) {
        const solid = SOLID.includes(data.type);
        if (!solid && !HURTS.includes(data.type)) continue;
        const inTheWay = bounds.bottom < y + size * 0.15 && bounds.top > y - size * 0.15;
        if (inTheWay && bounds.left > front && bounds.left < front + reach * speed) return true;
        const surface = gravityDirection === 1 ? bounds.top : bounds.bottom;
        const next = front + speed / 10;
        if (solid && Math.abs(surface - feet) < 0.4 && bounds.left < next && bounds.right > next) supported = true;
    }
    return !supported;
}

/** The middle of the opening ahead that is the closest to what flies. */
function openingAhead({ x, y, speed }: Physics, objects: readonly RaceObject[], reach: number) {
    const walls = objects
        .filter(({ data }) => SOLID.includes(data.type) || HURTS.includes(data.type))
        .map(({ bounds }) => bounds)
        .filter(({ left, right }) => right > x && left < x + reach * speed)
        .toSorted((a, b) => a.bottom - b.bottom);
    let opening = y;
    let nearest = Number.POSITIVE_INFINITY;
    let floor = Number.NEGATIVE_INFINITY;
    for (const { bottom, top } of [...walls, { bottom: Number.POSITIVE_INFINITY, top: 0 }]) {
        const distance = Math.max(floor - y, y - bottom, 0);
        if (bottom - floor > 1 && distance < nearest) {
            nearest = distance;
            opening = (Math.max(floor, y - 3) + Math.min(bottom, y + 3)) / 2;
        }
        floor = Math.max(floor, top);
    }
    return opening;
}

const isOnRing = ({ x, y, size, used }: Physics, objects: readonly RaceObject[]) =>
    objects.some((object) => {
        const { left, right, bottom, top } = object.bounds;
        const [away, above] = [(left + right) / 2 - x, (bottom + top) / 2 - y];
        const { type } = object.data;
        return (type === 'Ring' || type === 'GravityRing') && !used.has(object) && Math.hypot(away, above) < size;
    });

/** What the robot would do with the button; null where it changes nothing. */
function wish(physics: Physics, objects: readonly RaceObject[], reach: number) {
    if (flies(physics) || physics.mode === 'Saucer') {
        return physics.y + physics.velocityY * 0.15 < openingAhead(physics, objects, reach);
    }
    if (physics.grounded) return isStopped(physics, objects, reach);
    return isOnRing(physics, objects) ? true : null;
}

function moveTo(run: Run, held: boolean) {
    if (run.physics.held === held) return;
    moveButton(run.physics);
    run.button.push(run.step);
}

export function findRun({ course: { around, length }, reach, giveUpAt = 1, onTry }: RobotPlan) {
    const giveUpX = giveUpAt >= 1 ? Number.POSITIVE_INFINITY : length * giveUpAt;
    const aside: Choice[] = [
        { run: startRun(), held: true },
        { run: startRun(), held: false },
    ];
    const seen = new Set<string>();
    let best = startRun();

    /** Follows one choice and leaves the other aside. */
    const choose = (run: Run) => {
        const held = wish(run.physics, around(run.physics.x), reach);
        if (held === null) return false;
        aside.push({ run: copyOf(run), held: !held });
        return held;
    };
    /** A quarter of a beat. */
    const play = (run: Run, held: boolean, way: Point[]) => {
        const { physics } = run;
        // A cube only answers a new press: the one before has to be over.
        if (!flies(physics)) moveTo(run, false);
        moveTo(run, held);
        for (let count = 0; count < STEPS_PER_CHOICE && run.alive && physics.x < length; count += 1) {
            run.alive = stepRun(physics, around(physics.x));
            run.step += 1;
            way.push([physics.x, physics.y]);
        }
    };

    for (let tries = 0; tries < MAX_TRIES; tries += 1) {
        const choice = aside.pop();
        if (!choice) break;
        const { run } = choice;
        const { physics } = run;
        const way: Point[] = [[physics.x, physics.y]];
        let { held } = choice;
        while (run.alive && physics.x < length) {
            play(run, held, way);
            const place = placeOf(run);
            // A robot does not walk twice in its own steps.
            if (seen.has(place)) break;
            seen.add(place);
            held = physics.x < giveUpX && choose(run);
        }
        onTry?.(way, run);
        if (run.alive && physics.x >= length) return { button: run.button, finished: true };
        if (physics.x > best.physics.x) best = run;
        if (physics.x >= giveUpX) break;
    }
    return { button: best.button, finished: false };
}
