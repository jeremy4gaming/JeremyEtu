import { floorAt } from '../course.ts';
import { disposeMesh } from '../meshes/dispose.ts';
import { createRecordFlag } from '../meshes/finish.ts';
import { improveRecord, parseRecords } from '../records.ts';
import { reportIgnoredError } from '../report.ts';
import { courseId, state } from './context.ts';

/** The third version: the first two were about other courses, under the same names. */
const STORAGE_KEY = 'immersive-records-v3';
/** Under this, a flag would only mark the start line. */
const WORTH_A_FLAG = 3;

export function restoreRecords() {
    try {
        state.records = parseRecords(localStorage.getItem(STORAGE_KEY));
    } catch (error) {
        reportIgnoredError('records.restore', error);
        state.records = {};
    }
}

export function saveRecord() {
    const { race, records } = state;
    race.isRecord = improveRecord(records, courseId(), race.progress);
    if (!race.isRecord) return;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state.records));
    } catch (error) {
        reportIgnoredError('records.save', error);
    }
}

/** Shows where the best try ended; nothing to beat once the course is finished. */
export function placeRecordFlag() {
    const { view, level, records } = state;
    if (view.recordFlag) {
        view.recordFlag.removeFromParent();
        disposeMesh(view.recordFlag);
        view.recordFlag = null;
    }

    const { open } = level;
    const percent = records[open?.id ?? ''] ?? 0;
    if (!view.picture || !open || percent < WORTH_A_FLAG || percent >= 100) return;
    const x = (open.course.length * percent) / 100;
    const floor = floorAt(
        open.stage.objects.map(({ data }) => data),
        x
    );
    view.recordFlag = createRecordFlag(x, floor, percent);
    view.picture.scene.add(view.recordFlag);
}
