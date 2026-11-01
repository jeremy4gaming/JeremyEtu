// Flow V4: the Libre storm chase, from state.storm (Storm.js: gap u, danger
// 0..1 = 1 - gap / 120, warn 0..2, lastChance, caught). Pure, allocation-free
// with `out`; every value is monotonic in danger: the roar grows as danger²
// and its low-pass opens from toneFar (distant, muffled) to toneNear (the
// wall on top of the rider); it pans from behind-left toward the centre; the
// rumble grows as danger^1.5. Zen and Voyage have no storm (silent).
import { unit } from './weather.ts';
import type { StormAudio, StormInput } from './types.ts';

export const STORM_AUDIO = Object.freeze({
    roar: 0.045,
    rumble: 0.05,
    toneFar: 180,
    toneNear: 2600,
    panFar: -0.75,
    panNear: -0.15,
});

export function createStormAudio(): StormAudio {
    return { danger: 0, roar: 0, rumble: 0, tone: STORM_AUDIO.toneFar, pan: STORM_AUDIO.panFar, tension: 0 };
}

export function stormAudio(storm: StormInput | null | undefined, mode: string, out: StormAudio = createStormAudio()) {
    out.danger = out.roar = out.rumble = out.tension = 0;
    out.tone = STORM_AUDIO.toneFar;
    out.pan = STORM_AUDIO.panFar;
    if (!storm || typeof storm !== 'object' || storm.enabled !== true || mode === 'zen' || mode === 'voyage')
        return out;
    const danger = storm.caught === true ? 1 : unit(storm.danger, 0);
    out.danger = danger;
    out.roar = STORM_AUDIO.roar * danger * danger;
    out.rumble = STORM_AUDIO.rumble * danger ** 1.5;
    out.tone = STORM_AUDIO.toneFar * (STORM_AUDIO.toneNear / STORM_AUDIO.toneFar) ** danger;
    out.pan = STORM_AUDIO.panFar + (STORM_AUDIO.panNear - STORM_AUDIO.panFar) * danger;
    out.tension = storm.lastChance === true || storm.caught === true ? 2 : (storm.warn ?? 0) >= 2 ? 1 : 0;
    return out;
}
