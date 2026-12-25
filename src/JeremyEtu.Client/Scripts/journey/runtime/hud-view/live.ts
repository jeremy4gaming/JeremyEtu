// What is read aloud: one message at a time, never faster than a voice can say them.
import type { Hud } from './types.ts';
import { refOf } from './writers.ts';

const INTERVAL_MS = 1500;

/** One that waits only gives its place to another that matters as much. */
export function queueLive({ live }: Hud, message: string, priority: number) {
    if (live.pending !== null && priority < live.priority) return;
    live.pending = message;
    live.priority = priority;
}

export function flushLive(hud: Hud, now: number) {
    const { live } = hud;
    if (live.pending === null || now - live.last < INTERVAL_MS) return;
    refOf(hud, 'live').textContent = live.pending;
    live.pending = null;
    live.last = now;
}
