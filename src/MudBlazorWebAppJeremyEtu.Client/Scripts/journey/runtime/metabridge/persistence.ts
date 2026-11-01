// Throttled save of the meta model (≤ 1 per SAVE_INTERVAL). Refused writes
// (read-only / newer tab / unavailable) are not retried in a loop.
import { writeSave } from '../../meta/Save.ts';
import type { LoadResult, resolveStorage } from '../../meta/Save.ts';
import type { createModel } from '../../meta/Progression.ts';
import type { TimerHandle } from './types.ts';

export const SAVE_INTERVAL = 1000;

export interface SaverOptions {
    model: ReturnType<typeof createModel>;
    store: ReturnType<typeof resolveStorage>;
    readOnly: boolean;
    status: LoadResult['status'];
    clock: () => number;
    now: () => number;
    setTimer: ((handler: () => void, ms: number) => TimerHandle) | undefined;
    clearTimer: ((handle: TimerHandle) => void) | undefined;
    isDisposed: () => boolean;
}

export function createSaver({
    model,
    store,
    readOnly,
    status,
    clock,
    now,
    setTimer,
    clearTimer,
    isDisposed,
}: SaverOptions) {
    let saveStatus = status;
    let lastSave = -Infinity;
    let timer: TimerHandle | null = null;

    function flush() {
        if (timer !== null) {
            clearTimer?.(timer);
            timer = null;
        }
        if (!model.dirty) return saveStatus;
        const result = writeSave(store, model.save, { now: clock, readOnly });
        saveStatus = result.status;
        lastSave = now();
        model.dirty = false;
        return saveStatus;
    }

    function schedule() {
        if (isDisposed() || timer !== null || !model.dirty) return;
        const wait = Math.max(0, lastSave + SAVE_INTERVAL - now());
        if (wait === 0 || !setTimer) {
            flush();
            return;
        }
        timer = setTimer(() => {
            timer = null;
            flush();
        }, wait);
    }

    return { flush, schedule, status: () => saveStatus };
}
