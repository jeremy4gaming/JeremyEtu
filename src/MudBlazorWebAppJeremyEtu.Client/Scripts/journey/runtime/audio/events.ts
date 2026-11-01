// --- Flow V4: event-bus cues (state.events, meta/Events.js) ---------------
// Subscribed once per audio graph (initAudio, or lazily on the first frame if
// the bus appears later), removed by disposeAudio. Flow is off in Zen and the
// storm only exists in Libre, so these never fire there.
import { musicSting, playSfx } from './cues.ts';
import type { AudioGraph, AudioState, BusEvent } from './types.ts';

export function attachAudioEvents(state: AudioState) {
    const audio = state.audio;
    const bus = state.events;
    if (!audio || audio.events || typeof bus?.on !== 'function') return false;
    const off: Array<() => void> = [];
    const on = (type: string, listener: (event: BusEvent) => void) =>
        off.push(bus.on(type, (payload) => listener(payload as BusEvent)));
    on('flow:start', (event: BusEvent) => {
        if (state.mode === 'zen') return;
        playSfx(state, 'flowStart', { level: event?.level });
        musicSting(state, 'flow');
    });
    on('flow:end', (event: BusEvent) => {
        if (event?.reason === 'timeout') playSfx(state, 'flowEnd');
    });
    on('storm:warn', (event: BusEvent) => {
        const level = event?.lastChance ? 3 : event?.level;
        if ((level ?? 0) >= 1) playSfx(state, 'stormWarn', { level });
    });
    on('storm:caught', () => playSfx(state, 'stormCaught'));
    on('gap:clear', (event: BusEvent) =>
        playSfx(state, 'gapClear', { close: event?.close === true, width: event?.width })
    );
    on('obstacle:clear', (event: BusEvent) => {
        if (event?.close === true) playSfx(state, 'closeCall');
    });
    audio.events = { bus, off };
    return true;
}

export function detachAudioEvents(audio: AudioGraph | null) {
    if (!audio?.events) return;
    for (const off of audio.events.off) {
        try {
            off();
        } catch {
            /* Bus already cleared. */
        }
    }
    audio.events = null;
}
