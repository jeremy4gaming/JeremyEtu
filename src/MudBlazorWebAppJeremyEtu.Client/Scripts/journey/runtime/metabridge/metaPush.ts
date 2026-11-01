// Throttled push of the meta snapshot to the menus (≤ 1 per META_INTERVAL while dirty).
import type { TimerHandle } from './types.ts';

export const META_INTERVAL = 2000;

export interface MetaPushOptions {
    onMeta: ((snapshot: unknown) => unknown) | null;
    now: () => number;
    setTimer: ((handler: () => void, ms: number) => TimerHandle) | undefined;
    clearTimer: ((handle: TimerHandle) => void) | undefined;
    isDisposed: () => boolean;
    snapshot: () => unknown;
}

export function createMetaPush({ onMeta, now, setTimer, clearTimer, isDisposed, snapshot }: MetaPushOptions) {
    let timer: TimerHandle | null = null;
    let lastMeta = -Infinity;
    let dirty = false;

    function send() {
        if (timer !== null) {
            clearTimer?.(timer);
            timer = null;
        }
        dirty = false;
        lastMeta = now();
        if (typeof onMeta === 'function') {
            try {
                onMeta(snapshot());
            } catch (error) {
                console.error('[meta] onMeta failed', error);
            }
        }
    }

    function push(immediate = false) {
        if (isDisposed()) return;
        dirty = true;
        if (immediate) {
            send();
            return;
        }
        if (timer !== null) return;
        const wait = Math.max(0, lastMeta + META_INTERVAL - now());
        if (wait === 0 || !setTimer) {
            send();
            return;
        }
        timer = setTimer(() => {
            timer = null;
            if (dirty && !isDisposed()) send();
        }, wait);
    }

    function cancel() {
        if (timer !== null) {
            clearTimer?.(timer);
            timer = null;
        }
    }

    return { push, cancel };
}
