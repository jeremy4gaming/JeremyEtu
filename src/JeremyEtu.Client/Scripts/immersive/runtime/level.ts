import type { Object3D } from 'three/webgpu';
import { restartMeasurement } from '../../shared/render-quality.ts';
import { createBackdrop } from '../backdrop.ts';
import type { LevelData, VisualProfile } from '../course.ts';
import { createFinishGate, createRunway } from '../finish.ts';
import { API_BASE } from '../config.ts';
import { buildMeshForObject, disposeMesh } from '../meshes.ts';
import { computeBounds, hashText, reportIgnoredError } from '../util.ts';
import { courseLength, state } from './context.ts';
import { joinRealtimeLevel } from './realtime.ts';
import { placeRecordFlag } from './records.ts';
import { prepareRobots } from './robots.ts';
import { resetRun } from './run.ts';
import { sendState } from './sync.ts';
import { getAudioProfile, getVisualProfile } from './theme.ts';

async function getJson<T>(path: string): Promise<T> {
    const response = await fetch(`${API_BASE}/${path}`);
    if (!response.ok) {
        throw new Error(`${path} : ${response.status}`);
    }
    return response.json() as Promise<T>;
}

/** The last course asked wins, whatever the order of the answers. */
export async function loadLevel(levelId: string | undefined, resetAttempts: boolean = true) {
    if (!levelId) {
        return;
    }

    const opening = openLevel(levelId, resetAttempts, () => state.level.opening === opening);
    state.level.opening = opening;
    if (!(await opening)) {
        return;
    }
    await Promise.all([joinRealtimeLevel(), loadLeaderboard()]);
    await sendState();
}

/** False when the course could not be opened, or when another one was asked in the meantime. */
async function openLevel(levelId: string, resetAttempts: boolean, isLatest: () => boolean) {
    const { level, race } = state;
    let loaded: LevelData | null = null;
    try {
        loaded = await getJson<LevelData>(`levels/${levelId}`);
    } catch (error) {
        reportIgnoredError('level.load', error);
    }
    if (!isLatest()) {
        return false;
    }

    level.opening = null;
    if (loaded) {
        level.current = loaded;
        level.id = loaded.metadata.id;
        level.leaderboard = [];
        if (resetAttempts) {
            race.attempts = 0;
        }
        rebuildLevel();
        resetRun(false, false);
        if (state.notice === 'course') state.notice = null;
    } else {
        level.startWhenOpen = false;
        state.notice = 'course';
    }
    await sendState();
    return loaded !== null;
}

export async function loadLeaderboard() {
    const { level } = state;
    const levelId = level.id;
    if (!levelId) {
        return;
    }

    try {
        const scores = await getJson<unknown[]>(`scores/level/${levelId}`);
        if (level.id === levelId) level.leaderboard = scores;
    } catch (error) {
        reportIgnoredError('scores.load', error);
    }
}

export function rebuildLevel() {
    const { level, view } = state;
    const scene = view.scene;
    if (!scene) {
        return;
    }

    // Another course does not cost the same.
    restartMeasurement(view.rendering);
    for (const mesh of level.meshes) {
        scene.remove(mesh);
        disposeMesh(mesh);
    }

    level.meshes = [];
    level.objects = [];
    level.finishGate = null;

    if (!level.current?.objects) {
        return;
    }

    const visual = getVisualProfile();
    for (const data of level.current.objects) {
        const mesh = buildMeshForObject(data, visual);
        if (!mesh) continue;
        addLevelMesh(mesh);
        level.objects.push({ data, mesh, bounds: computeBounds(data) });
    }
    const runway = createRunway(level.current.objects, visual);
    if (runway) addLevelMesh(runway);
    level.finishGate = createFinishGate(courseLength(), getAudioProfile().accent);
    addLevelMesh(level.finishGate);
    replaceBackdrop(visual);
    prepareRobots();
    placeRecordFlag();
}

function replaceBackdrop(visual: VisualProfile) {
    const { view, level } = state;
    if (view.backdrop) {
        view.camera?.remove(view.backdrop.group);
        disposeMesh(view.backdrop.group);
    }
    view.backdrop = createBackdrop(visual, hashText(level.id ?? ''));
    view.camera?.add(view.backdrop.group);
    view.look = null;
}

function addLevelMesh(group: Object3D) {
    state.view.scene?.add(group);
    state.level.meshes.push(group);
}
