// Turns a score into a course: the run comes first, on the beats of its song, and the course is laid around it.
import { BIG_COIN_COUNT_PER_LEVEL } from '../../Scripts/immersive/config.ts';
import { toCourse } from '../../Scripts/immersive/course.ts';
import type { LevelData } from '../../Scripts/immersive/course.ts';
import { playRun } from '../../Scripts/immersive/gameplay.ts';
import type { Song } from '../../Scripts/immersive/music/song.ts';
import { layBall } from './ball.ts';
import { layCube } from './cube.ts';
import { layDart, laySaucer, layShip, roomFor } from './flight.ts';
import { enter } from './portals.ts';
import { leewayOf } from './rhythm.ts';
import { followSong } from './score.ts';
import type { Part, Score } from './score.ts';
import type { Space } from './space.ts';
import { Stage, placeInSong } from './stage.ts';
import type { Point } from './stage.ts';
import { RUNWAY, tidy } from './terrain.ts';

interface Composed {
    level: LevelData;
    /** The run that the course is built around, where it is at each step, and those that take its big coins. */
    button: readonly number[];
    way: readonly Point[];
    detours: readonly (readonly number[])[];
}

export function compose(id: string, score: Score, song: Song): Composed {
    const stage = new Stage(leewayOf(score.difficulty, song.tempo));
    const traps: ((space: Space) => void)[] = [];
    for (const { part } of followSong(score, song)) {
        const { step } = stage;
        try {
            enter(stage, part);
            const trap = lay(stage, part, score.difficulty);
            if (trap) traps.push(trap);
        } catch (error) {
            throw new Error(`${id}, part of ${placeInSong(step)}, at ${placeInSong(stage.step)}`, { cause: error });
        }
    }
    const space = stage.rehearse();
    for (const trap of traps) trap(space);
    const length = tidy(stage.physics.x);
    for (const side of [1, -1] as const) stage.terrain.close(side, length + RUNWAY);
    const objects = stage.terrain.placed.map(({ data }) => data).filter(({ width }) => width > 0);
    const { name, difficulty, theme } = score;
    const level = { id, name, difficulty, length, theme, objects: objects.toSorted((a, b) => a.x - b.x) };
    return { level, button: stage.button, way: stage.way, detours: stage.detours() };
}

/** The run that the course was built around is still the same on it, and each detour takes its coin. */
export function check({ level, button, way, detours }: Composed) {
    const course = toCourse(level);
    let step = 0;
    playRun(course, button, ({ x, y }) => {
        const place = way[step];
        if (place && Math.hypot(place.x - x, place.y - y) > 1e-6) {
            throw new Error(`${level.id}: the run leaves its way at ${placeInSong(step)}`);
        }
        step += 1;
    });
    if (detours.length !== BIG_COIN_COUNT_PER_LEVEL) throw new Error(`${level.id} has ${detours.length} big coins`);
    for (const [coin, moves] of [button, ...detours].entries()) {
        const { finished, physics, steps } = playRun(course, moves);
        const run = coin === 0 ? 'The run' : `The way to the coin ${coin}`;
        if (!finished) throw new Error(`${level.id}: ${run} crashes at ${placeInSong(steps)}`);
        const taken = Array.from(physics.used).some(({ data }) => data.type === 'BigCoin' && data.value === coin);
        if (coin > 0 && !taken) throw new Error(`${level.id}: ${run} misses it`);
    }
}

function lay(stage: Stage, part: Part, difficulty: number) {
    switch (part.mode) {
        case 'Ship':
            stage.endTaps();
            return layShip(stage, part, roomFor(difficulty));
        case 'Dart':
            stage.endTaps();
            layDart(stage, part);
            return null;
        case 'Saucer':
            return laySaucer(stage, part, roomFor(difficulty));
        case 'Ball':
        case 'Bolt':
            return layBall(stage, part);
        default:
            return layCube(stage, part);
    }
}
