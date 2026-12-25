// The ranking of the course. The game goes on without it.
import { reportIgnoredError } from '../report.ts';
import { getJson, postJson } from './api.ts';
import { courseId, state } from './context.ts';
import { getPlayerName } from './players.ts';
import { pushState } from './sync.ts';

export async function loadLeaderboard() {
    const id = courseId();
    if (!id) return;
    try {
        const scores = await getJson<unknown[]>(`scores/level/${id}`);
        if (courseId() !== id) return;
        state.level.leaderboard = scores;
        pushState();
    } catch (error) {
        reportIgnoredError('scores.load', error);
    }
}

/** The button, not the result: the server plays the run again and works it out by itself. */
export async function submitScore() {
    const { attempts, button } = state.race;
    try {
        await postJson('scores', { playerName: getPlayerName(), levelId: courseId(), attempts, button });
        await loadLeaderboard();
    } catch (error) {
        reportIgnoredError('score.submit', error);
    }
}
