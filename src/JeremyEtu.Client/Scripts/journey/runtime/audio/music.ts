// What the score follows on every image of a run.
import { comboActive, comboMultiplier } from '../../combo.ts';
import type { JourneyState } from '../state.ts';
import { updateRideSfx } from './ride.ts';
import { stormTension } from './storm.ts';

export function updateMusic(state: JourneyState) {
    const { scoreMusic: score, sequence, flow, storm, speed } = state;
    if (score) {
        // The Voyage goes from one landscape to the next.
        if (sequence) score.setBiome(sequence.levelAt(state.x).id);
        score.setFlow(flow.level, state.mode === 'voyage');
        // In steps, so that a front that closes in does not slide the score on every image.
        score.setStorm(Math.round(storm.danger * 50) / 50, stormTension(storm));
        score.setIntensity(state.wipeout > 0 ? 0 : speed, heardMultiplier(state));
        score.update(speed, !state.grounded, !state.sound || state.volumes.music === 0);
    }
    updateRideSfx(state);
}

/** Of the chain under way, at least 2 in Flow, and nothing while the rider gets up. */
function heardMultiplier({ wipeout, combo, flow }: JourneyState) {
    if (wipeout > 0) return 0;
    const chain = comboActive(combo) ? comboMultiplier(combo) : 0;
    return flow.active ? Math.max(2, chain) : chain;
}
