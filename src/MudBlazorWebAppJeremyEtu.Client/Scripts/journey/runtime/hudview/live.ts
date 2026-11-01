// File de la zone live « polie » : au plus une annonce toutes les LIVE_INTERVAL ms.
import type { Hud } from './types.ts';
import { refOf } from './writers.ts';

const LIVE_INTERVAL = 1500; // ms between polite announcements (R6)

// Queue a polite announcement; at most one is spoken every LIVE_INTERVAL ms
// (flushed by the ~5 Hz HUD update). A queued message is replaced only by one
// of equal or higher priority (0 pickups, 1 route hints/combo, 2 results).
export function queueLive(hud: Hud, message: string, priority = 0) {
    if (hud.live.pending !== null && priority < hud.live.priority) return;
    hud.live.pending = message;
    hud.live.priority = priority;
}

export function flushLive(hud: Hud, now: number) {
    if (hud.live.pending === null || now - hud.live.last < LIVE_INTERVAL) return;
    // Replacing the text node (not appending) keeps the region small; the
    // region itself stays in the DOM so every change is announced.
    refOf(hud, 'live').textContent = hud.live.pending;
    hud.live.pending = null;
    hud.live.last = now;
}
