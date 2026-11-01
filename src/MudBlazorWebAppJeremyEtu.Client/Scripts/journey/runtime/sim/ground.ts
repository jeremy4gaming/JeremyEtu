import { gapAt, routeDecision, skywayHeight, skywayProfileHeight } from '../../WorldSequence.ts';
import { SKYWAY_LINKS, supportCombo } from '../../Combo.ts';
import { announce } from '../Feedback.ts';
import { playSfx } from '../Audio.ts';
import { ONBOARD, teachPump } from '../Onboarding.ts';
import { course, pathHeight, terrainHeight } from '../Track.ts';
import { carriedDive } from './press.ts';
import { pastForkEntrance } from './route.ts';
import type { SimState } from './types.ts';

// Grounded rider on the path: the skyway ramp, deck and lip edges, pumping hints.
export function stepGround(state: SimState, slope: number): string | null {
    // Flow V1: holding is a dive now, so only an actual jump before the
    // ramp (skipSkywayRamp, set by jump()) keeps the lower line.
    const enteredVia = takeSkywayRamp(state);
    const ground = terrainHeight(state, state.x);
    if (state.route === 'skyway' && skywayHeight(course(state), state.x, ground) === null) {
        dropFromDeck(state, slope, ground);
    } else if (state.route === 'ground' && gapAt(course(state), state.x)) {
        leaveLip(state, slope);
    } else {
        state.y = pathHeight(state, state.x) + 0.45;
    }
    if (pastForkEntrance(state)) state.skipSkywayRamp = false;
    if ((state.onboard & (ONBOARD.pump | ONBOARD.crest)) !== (ONBOARD.pump | ONBOARD.crest)) teachPump(state, slope);
    return enteredVia;
}

function takeSkywayRamp(state: SimState): string | null {
    const onRamp =
        state.route === 'ground' &&
        routeDecision(course(state), state.x, terrainHeight(state, state.x), state.y, state.skipSkywayRamp) ===
            'skyway';
    if (!onRamp) return null;
    state.route = 'skyway';
    state.lastLandingRoute = 'skyway';
    // Rolling into the upper passage only extends a live chain (support).
    supportCombo(state.combo, SKYWAY_LINKS);
    announce(state, 'PASSAGE HAUT · SUIVEZ LES ÉCLATS');
    playSfx(state, 'skyway');
    return 'ramp';
}

// Flow V2: a deck gap drops the rider along the deck's slope (jump it
// to stay high); the deck's end keeps its little release lift.
function dropFromDeck(state: SimState, slope: number, ground: number) {
    const overGap = skywayProfileHeight(course(state), state.x, ground) !== null;
    state.route = 'ground';
    state.grounded = false;
    state.rollOff = true;
    state.vy = overGap ? slope * state.speed : Math.max(1.5, state.speed * 0.12);
    carriedDive(state);
}

// Flow V2: the lip ends under the board: leave it along its slope
// (the coyote window still allows the jump).
function leaveLip(state: SimState, slope: number) {
    state.grounded = false;
    state.rollOff = true;
    state.vy = Math.max(0, slope) * state.speed;
    carriedDive(state);
}
