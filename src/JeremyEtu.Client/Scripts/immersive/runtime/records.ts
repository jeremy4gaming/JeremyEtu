import { WORLD } from '../config.ts';
import { createRecordFlag, disposeMesh } from '../meshes.ts';
import { improveRecord, parseRecords } from '../records.ts';
import { reportIgnoredError } from '../report.ts';
import { courseLength, state } from './context.ts';

const STORAGE_KEY = 'immersive-records-v1';

export function restoreRecords() {
    try {
        state.records = parseRecords(localStorage.getItem(STORAGE_KEY));
    } catch (error) {
        reportIgnoredError('records.restore', error);
        state.records = {};
    }
}

export function saveRecord() {
    if (!improveRecord(state.records, state.level.id, state.race.progress)) {
        return;
    }
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state.records));
    } catch (error) {
        reportIgnoredError('records.save', error);
    }
}

/** Shows where the best attempt ended; nothing to beat once the level is finished. */
export function placeRecordFlag() {
    const { view, level } = state;
    if (view.recordFlag) {
        view.scene?.remove(view.recordFlag);
        disposeMesh(view.recordFlag);
        view.recordFlag = null;
    }

    const percent = state.records[level.id ?? ''] ?? 0;
    if (!view.scene || !level.current || percent < 3 || percent >= 100) {
        return;
    }
    const x = WORLD.startX + (courseLength() * percent) / 100;
    view.recordFlag = createRecordFlag(x, percent);
    view.scene.add(view.recordFlag);
}
