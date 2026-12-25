// How the storm of a Libre run is heard. In the other modes, its danger stays at 0.
import { lerp } from '../../../shared/math.ts';
import type { Storm } from '../../storm.ts';

/** From far behind on the left, and muffled, to the wall of sand over the rider. */
export const STORM_BED = Object.freeze({
    roar: 0.045,
    rumble: 0.05,
    tone: { far: 180, near: 2600 },
    pan: { far: -0.75, near: -0.15 },
});

export function stormBed(danger: number) {
    const { roar, rumble, tone, pan } = STORM_BED;
    return {
        roar: roar * danger ** 2,
        rumble: rumble * danger ** 1.5,
        tone: tone.far * (tone.near / tone.far) ** danger,
        pan: lerp(pan.far, pan.near, danger),
    };
}

/** What it adds to the score: 1 when the front is near, 2 from the last chance on. */
export const stormTension = ({ warn, lastChance, caught }: Storm) => (lastChance || caught ? 2 : warn >= 2 ? 1 : 0);
