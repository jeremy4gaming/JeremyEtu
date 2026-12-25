import { seedFromString } from '../../shared/random.ts';
import { restartMeasurement } from '../../shared/render-quality.ts';
import { createBackdrop } from '../backdrop.ts';
import type { LevelData } from '../course.ts';
import { openCourse } from '../gameplay.ts';
import { disposeMesh } from '../meshes/dispose.ts';
import { buildStage } from '../meshes/stage.ts';
import { songOf } from '../music/songs.ts';
import { reportIgnoredError } from '../report.ts';
import { themeOf } from '../themes.ts';
import { getJson } from './api.ts';
import { openSong } from './audio.ts';
import { state } from './context.ts';
import { joinRealtimeLevel } from './realtime.ts';
import { prepareRobots } from './robots.ts';
import { resetRun } from './run.ts';
import { loadLeaderboard } from './scores.ts';
import { sendState } from './sync.ts';

/** The last course asked wins, whatever the order of the answers. */
export async function loadLevel(id: string) {
    const opening = openLevel(id, () => state.level.opening === opening);
    state.level.opening = opening;
    if (!(await opening)) return;
    await Promise.all([joinRealtimeLevel(), loadLeaderboard()]);
    await sendState();
}

/** False when the course could not be opened, or when another one was asked in the meantime. */
async function openLevel(id: string, isLatest: () => boolean) {
    const { level } = state;
    let opened = false;
    try {
        const data = await getJson<LevelData>(`levels/${id}`);
        if (!isLatest()) return false;
        showLevel(data);
        opened = true;
    } catch (error) {
        if (!isLatest()) return false;
        reportIgnoredError('level.load', error);
        level.startWhenOpen = false;
        state.notice = 'course';
    }
    level.opening = null;
    await sendState();
    return opened;
}

function showLevel(data: LevelData) {
    const { level, view, race } = state;
    const song = songOf(data.id);
    // A course is played on its song: without one, there is no pace.
    if (!song) throw new Error(`${data.id} has no song`);

    closeLevel();
    const { id, name, length } = data;
    const theme = themeOf(data.theme);
    const stage = buildStage(data, theme);
    const backdrop = createBackdrop(theme, seedFromString(id));
    level.open = { id, name, theme, song, stage, backdrop, course: openCourse(stage.objects, length) };
    level.leaderboard = [];
    race.attempts = 0;
    if (state.notice === 'course') state.notice = null;

    view.picture?.scene.add(stage.group);
    view.picture?.camera.add(backdrop.group);
    // Another course does not cost the same.
    restartMeasurement(view.rendering);
    prepareRobots();
    openSong();
    resetRun(false);
}

/** What was on screen makes room for what comes. */
export function closeLevel() {
    const { open } = state.level;
    if (!open) return;
    for (const group of [open.stage.group, open.backdrop.group]) {
        group.removeFromParent();
        disposeMesh(group);
    }
    state.level.open = null;
}
