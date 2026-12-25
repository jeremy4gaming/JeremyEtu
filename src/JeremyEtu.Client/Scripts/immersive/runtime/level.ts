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
import { keepCourse } from './last-course.ts';
import { joinRealtimeLevel } from './realtime.ts';
import { prepareRobots } from './robots.ts';
import { resetRun } from './run.ts';
import { loadLeaderboard } from './scores.ts';
import { pushState } from './sync.ts';

/** The last course asked wins, whatever the order of the answers. With `starts`, its run follows at once. */
export async function loadLevel(id: string, starts = false) {
    const { level } = state;
    const opening = openLevel(id, () => level.opening === opening);
    Object.assign(level, { chosen: id, opening, startWhenOpen: starts, leaderboard: [] });
    pushState();
    if (await opening) await Promise.all([joinRealtimeLevel(), loadLeaderboard()]);
}

const placeOfChosen = () => state.level.catalog.findIndex(({ id }) => id === state.level.chosen);

/** The next course of the menu, or the one before. After the last one comes the first. */
export function stepCourse(step: 1 | -1) {
    const { catalog } = state.level;
    const course = catalog.at((placeOfChosen() + step) % catalog.length);
    if (course && state.race.phase === 'lobby') void loadLevel(course.id);
}

/** Undefined after the last one. */
export const courseAfterChosen = () => state.level.catalog[placeOfChosen() + 1];

/** False when the course could not be opened, or when another one was asked in the meantime. */
async function openLevel(id: string, isLatest: () => boolean) {
    const { level } = state;
    let opened = false;
    try {
        const data = await getJson<LevelData>(`levels/${id}`);
        if (!isLatest()) return false;
        showLevel(data);
        keepCourse(id);
        opened = true;
    } catch (error) {
        if (!isLatest()) return false;
        reportIgnoredError('level.load', error);
        state.notice = 'course';
    }
    resetRun(opened && level.startWhenOpen);
    level.startWhenOpen = false;
    level.opening = null;
    pushState();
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
    race.attempts = 0;
    if (state.notice === 'course') state.notice = null;

    view.picture?.scene.add(stage.group);
    view.picture?.camera.add(backdrop.group);
    // Another course does not cost the same.
    restartMeasurement(view.rendering);
    prepareRobots();
    openSong();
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
