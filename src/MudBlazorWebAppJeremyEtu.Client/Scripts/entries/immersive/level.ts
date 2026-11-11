import type { Object3D } from 'three/webgpu';
import { buildLevelLayout } from '../../immersive/level-builder.ts';
import type { LevelObjectData, VisualProfile } from '../../immersive/level-builder.ts';
import { API_BASE } from '../../immersive/config.ts';
import { buildMeshForObject, disposeMesh } from '../../immersive/meshes.ts';
import type { LoadedLevel } from '../../immersive/state.ts';
import { computeBounds } from '../../immersive/util.ts';
import { createAuthHeaders } from './account.ts';
import { state } from './context.ts';
import { getCollectedBigCoinSet } from './economy-store.ts';
import { joinRealtimeLevel } from './realtime.ts';
import { required } from '../../shared/required.ts';
import { resetRun } from './run.ts';
import { sendState } from './sync.ts';
import { getAudioProfile, getVisualProfile } from './theme.ts';

export async function refreshGameData() {
    await loadLevelIndex();
    if (!state.level.id && state.level.catalog.length > 0) {
        state.level.id = required(state.level.catalog[0], 'level.catalog[0]').id;
    }
    if (state.level.id) {
        await loadLevel(state.level.id, false);
    }
    await sendState();
}

async function loadLevelIndex() {
    const response = await fetch(`${API_BASE}/levels`, { headers: createAuthHeaders() });
    if (!response.ok) {
        state.hud.message = 'Impossible de charger les niveaux.';
        return;
    }

    const levels = await response.json();
    state.level.catalog = Array.isArray(levels) ? levels : [];
}

export async function loadLevel(levelId: string | null | undefined, resetAttempts: boolean = true) {
    if (!levelId) {
        return;
    }

    const response = await fetch(`${API_BASE}/levels/${levelId}`, { headers: createAuthHeaders() });
    if (!response.ok) {
        state.hud.message = 'Niveau introuvable.';
        await sendState();
        return;
    }

    const loaded: LoadedLevel = await response.json();
    state.level.current = loaded;
    state.level.id = loaded.metadata.id ?? null;
    if (resetAttempts) {
        state.race.attempts = 0;
    }
    rebuildLevel();
    await loadLeaderboard();
    resetRun(false, false);
    await joinRealtimeLevel(true);
    state.hud.message = `${loaded.metadata.name} charge.`;
    await sendState();
}

export async function loadLeaderboard() {
    if (!state.level.id) {
        state.level.leaderboard = [];
        return;
    }

    const response = await fetch(`${API_BASE}/scores/level/${state.level.id}`, { headers: createAuthHeaders() });
    state.level.leaderboard = response.ok ? await response.json() : [];
}

export function rebuildLevel() {
    const { level, view } = state;
    const scene = view.scene;
    if (!scene) {
        return;
    }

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
    const layout = buildLevelLayout(level.current, {
        levelId: level.id ?? '',
        visual,
        accent: getAudioProfile().accent,
        quality: state.settings.quality,
        collected: getCollectedBigCoinSet(level.id),
    });

    for (const entry of layout.objects) {
        addLevelObject(entry.object, entry.hidden, visual);
    }
    scene.fog = layout.fog;
    addLevelMesh(layout.scenery);
    addLevelMesh(layout.finishGate);
    level.finishGate = layout.finishGate;
}

function addLevelObject(object: LevelObjectData, hidden: boolean, visual: VisualProfile) {
    const mesh = buildMeshForObject(object, visual);
    if (!mesh) {
        return;
    }

    mesh.visible = !hidden;
    state.view.scene?.add(mesh);
    state.level.meshes.push(mesh);
    state.level.objects.push({ data: object, mesh, bounds: computeBounds(object) });
}

function addLevelMesh(group: Object3D) {
    state.view.scene?.add(group);
    state.level.meshes.push(group);
}
