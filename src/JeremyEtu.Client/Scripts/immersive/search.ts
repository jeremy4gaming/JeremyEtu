// How a robot learns a course: it plays it, with the physics of the player, until a run reaches the end.
import { createPhysics, jump, stepRun } from './gameplay.ts';
import type { Course, ObjectType, Physics, RaceObject } from './gameplay.ts';

export interface RobotPlan extends Course {
    /** Distance at which the robot starts to jump over an obstacle: a careful robot jumps early. */
    reach: number;
    /** Share of the level after which the robot stops jumping and crashes; 1 = it tries to finish. */
    giveUpAt?: number;
    /** Every try, the last one included: the way of the cube since the choice that started it. */
    onTry?: (way: readonly Point[], run: Readonly<Run>) => void;
}

export type Point = readonly [x: number, y: number];

/** A run under way, with everything it takes to go on from there. */
interface Run {
    physics: Physics;
    step: number;
    jumps: number[];
    alive: boolean;
}

// The hardest course takes about 1,400 tries. After this many, the robot keeps the best run found so far.
const MAX_TRIES = 10_000;
const BUCKET = 8;
const BUCKET_MARGIN = 3;

const copyOf = ({ physics, step, jumps, alive }: Run): Run => ({
    physics: { ...physics, used: new Set(physics.used) },
    step,
    jumps: [...jumps],
    alive,
});

/** Two runs at the same place on the same step have the same future. */
const placeOf = ({ physics: { x, y, gravityDirection }, step }: Run) =>
    `${step}|${Math.round(y * 20)}|${gravityDirection}|${Math.round(x * 4)}`;

const WITHOUT_EFFECT: readonly ObjectType[] = ['Coin', 'BigCoin', 'Sign', 'Gem'];

/** Only the objects around the robot are tested, and those that can change its way. */
function nearbyObjects(objects: readonly RaceObject[]) {
    const relevant = objects.filter(({ data }) => !WITHOUT_EFFECT.includes(data.type));
    const buckets = new Map<number, RaceObject[]>();
    return (x: number) => {
        const index = Math.floor(x / BUCKET);
        let bucket = buckets.get(index);
        if (!bucket) {
            const left = index * BUCKET - BUCKET_MARGIN;
            const right = (index + 1) * BUCKET + BUCKET_MARGIN;
            bucket = relevant.filter(({ bounds }) => bounds.right > left && bounds.left < right);
            buckets.set(index, bucket);
        }
        return bucket;
    };
}

const OBSTACLES: readonly ObjectType[] = ['Block', 'Spike', 'Saw'];

function obstacleAhead({ x, y, size }: Physics, objects: readonly RaceObject[], reach: number) {
    const front = x + size / 2;
    return objects.some(
        ({ data, bounds }) =>
            OBSTACLES.includes(data.type) &&
            bounds.left > front &&
            bounds.left < front + reach &&
            bounds.bottom < y + size / 2 - 0.1 &&
            bounds.top > y - size / 2 + 0.1
    );
}

/** On the ground, the robot jumps or runs on. When it crashes, it goes back to its last choice and tries the other one. */
export function findJumps({ objects, length, reach, giveUpAt = 1, onTry }: RobotPlan) {
    const near = nearbyObjects(objects);
    const giveUpX = giveUpAt >= 1 ? Number.POSITIVE_INFINITY : length * giveUpAt;
    const start: Run = { physics: createPhysics(), step: 0, jumps: [], alive: true };
    const aside = [start];
    const seen = new Set<string>();
    let best = start;

    const play = (run: Run, jumpNow: boolean) => {
        if (jumpNow && jump(run.physics)) run.jumps.push(run.step);
        run.alive = stepRun(run.physics, near(run.physics.x));
        run.step += 1;
    };
    /** Follows one choice and leaves the other aside. False where a run has already been. */
    const choose = (run: Run) => {
        const place = placeOf(run);
        if (seen.has(place)) return false;
        seen.add(place);
        const jumpNow = obstacleAhead(run.physics, near(run.physics.x), reach);
        const other = copyOf(run);
        play(other, !jumpNow);
        aside.push(other);
        play(run, jumpNow);
        return true;
    };

    for (let tries = 0; tries < MAX_TRIES; tries += 1) {
        const run = aside.pop();
        if (!run) break;
        const { physics } = run;
        const way: Point[] = [[physics.x, physics.y]];
        while (run.alive && physics.x < length) {
            if (!physics.grounded || physics.x >= giveUpX) play(run, false);
            else if (!choose(run)) break;
            way.push([physics.x, physics.y]);
        }
        onTry?.(way, run);
        if (run.alive && physics.x >= length) return { jumps: run.jumps, finished: true };
        if (physics.x > best.physics.x) best = run;
        if (physics.x >= giveUpX) break;
    }
    return { jumps: best.jumps, finished: false };
}
