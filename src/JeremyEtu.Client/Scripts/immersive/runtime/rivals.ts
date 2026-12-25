// The others on the course, players or robots, as the track at the top of the screen shows them.
import { isOver, robotPose } from '../robots.ts';
import { state } from './context.ts';
import { robotsRace } from './robots.ts';

export interface Rival {
    id: string;
    color: string;
    /** Share of the course behind them. */
    share: number;
}

export function rivals(): Rival[] {
    const { level, presence, robots } = state;
    const length = level.open?.course.length ?? 0;
    if (length === 0) return [];
    const players = [...presence.remotePlayers]
        // The one who still chooses a course is not on the track.
        .filter(
            ([
                ,
                {
                    presence: { isAlive, isPaused, progress },
                },
            ]) => isAlive && (!isPaused || progress > 0)
        )
        .map(
            ([
                id,
                {
                    group,
                    presence: { color },
                },
            ]) => ({ id, color, share: group.position.x / length })
        );
    if (!robotsRace()) return players;
    const running = robots.runners.filter(({ path, step }) => path.finished || !isOver(path, step));
    return [
        ...running.map(({ name, color, path, step }) => ({
            id: name,
            color,
            share: robotPose(path, step).x / length,
        })),
        ...players,
    ];
}
