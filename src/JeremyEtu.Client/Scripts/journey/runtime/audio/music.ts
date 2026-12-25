// What the score follows on every image of a run.
import type { JourneyState } from '../state.ts';
import { updateRideSfx } from './ride.ts';
import { roadOf } from './road.ts';
import { stormTension } from './storm.ts';

export function updateMusic(state: JourneyState) {
    const { scoreMusic: score, storm } = state;
    if (score) {
        // In steps, so that a front that closes in does not slide the score on every image.
        score.setStorm(Math.round(storm.danger * 50) / 50, stormTension(storm));
        score.update(() => roadOf(state), !state.sound || state.volumes.music === 0);
    }
    updateRideSfx(state);
}
