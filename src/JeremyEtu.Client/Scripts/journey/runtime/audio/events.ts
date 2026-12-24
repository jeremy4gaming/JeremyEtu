// What is heard of the events of a run, besides the cues that the simulation plays itself.
import { musicSting, playSfx } from './cues.ts';
import type { JourneyState } from '../state.ts';

/** Returns what stops it. */
export const followRun = (state: JourneyState) =>
    state.events.listen((event) => {
        switch (event.type) {
            case 'flow:start':
                playSfx(state, 'flowStart');
                musicSting(state, 'flow');
                break;
            case 'flow:end':
                // After a fall, the sound of the fall is enough.
                if (event.reason === 'timeout') playSfx(state, 'flowEnd');
                break;
            case 'storm:warn':
                if (event.level > 0) playSfx(state, 'stormWarn', { level: event.lastChance ? 3 : event.level });
                break;
            case 'storm:caught':
                playSfx(state, 'stormCaught');
                break;
            case 'gap:clear':
                playSfx(state, 'gapClear', { close: event.close, width: event.width });
                break;
            case 'obstacle:clear':
                if (event.close) playSfx(state, 'closeCall');
                break;
        }
    });
