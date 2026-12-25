// What the run tells the score of the road ahead: when the board touches the sand, when the act ends, and how high the
// rider is. The rules are those of the run, so what they foresee is what happens, as long as the player does nothing else.
// The camera already foresees the landing.
import { clamp01 } from '../../../shared/math.ts';
import { comboActive, comboMultiplier } from '../../combo.ts';
import type { Road } from '../../music.ts';
import { ACT_LENGTH, nextTravelSpeed, travelProfile } from '../../world-sequence.ts';
import { predictLanding } from '../camera/landing.ts';
import type { JourneyState } from '../state.ts';
import { pathHeight, pathSlope, terrainHeight } from '../track.ts';

/** In seconds: further away, nothing has to be foreseen. */
const SIGHT = 4;
const STRIDE = 0.05;
/** In metres: how far around the rider the lowest ground is looked for, and how high above it a good jump goes. */
const AROUND = 60;
const HIGH = 32;

export function roadOf(state: JourneyState): Road {
    const { speed, combo, flow, wipeout, x } = state;
    const crest = (Math.floor(x / ACT_LENGTH) + 1) * ACT_LENGTH;
    return {
        speed: wipeout > 0 ? 0 : speed,
        chain: comboActive(combo) ? comboMultiplier(combo) : 0,
        flow: flow.active,
        fallen: wipeout > 0,
        flight: state.grounded ? null : { since: state.airTime, left: predictLanding(state).t },
        height: heightOf(state),
        crest: timeTo(state, crest),
        beyond: beyondOf(state, crest),
    };
}

/** Along the ground, the speed changes with each slope; in the air, it does not. */
function timeTo(state: JourneyState, goal: number) {
    if (!state.grounded) return (goal - state.x) / state.speed;
    const profile = travelProfile(state.mode);
    let { x, speed } = state;
    let time = 0;
    while (x < goal && time < SIGHT) {
        speed = nextTravelSpeed(speed, pathSlope(state, x), true, STRIDE, state.pumping, profile, state.speedCapBonus);
        x += speed * STRIDE;
        time += STRIDE;
    }
    return time + (goal - x) / speed;
}

function heightOf(state: JourneyState) {
    let low = pathHeight(state, state.x);
    for (let away = -AROUND; away <= AROUND; away += AROUND / 4)
        low = Math.min(low, terrainHeight(state, state.x + away));
    return clamp01((state.y - low) / HIGH);
}

function beyondOf({ sequence, level }: JourneyState, crest: number) {
    if (!sequence) return level?.id ?? '';
    return crest >= sequence.length ? null : sequence.levelAt(crest).id;
}
