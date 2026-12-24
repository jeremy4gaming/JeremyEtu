import { gapAt, routeDecision, skywayHeight, skywayProfileHeight } from '../../world-sequence.ts';
import { SKYWAY_LINKS, supportCombo } from '../../combo.ts';
import { announce } from '../feedback.ts';
import { playSfx } from '../audio.ts';
import { ONBOARD, teachPump } from '../onboarding.ts';
import { course, pathHeight, terrainHeight } from '../track.ts';
import { carriedDive } from './press.ts';
import { pastForkEntrance } from './route.ts';
import type { JourneyState } from '../state.ts';
import type { RouteEntry } from './types.ts';

// Grounded rider on the path: the skyway ramp, deck and lip edges, pumping hints.
export function stepGround(state: JourneyState, slope: number): RouteEntry {
    // Holding is a dive now, so only an actual jump before the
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

function takeSkywayRamp(state: JourneyState): RouteEntry {
    const onRamp =
        state.route === 'ground' &&
        routeDecision(course(state), state.x, terrainHeight(state, state.x), state.y, state.skipSkywayRamp) ===
            'skyway';
    if (!onRamp) return null;
    state.route = 'skyway';
    state.lastLandingRoute = 'skyway';
    // Rolling into the upper passage only extends a live chain (support).
    supportCombo(state.combo, SKYWAY_LINKS);
    announce(state, 'PASSAGE HAUT · SUIS LES ÉCLATS');
    playSfx(state, 'skyway');
    return 'ramp';
}

// A deck gap drops the rider along the deck's slope (jump it
// to stay high); the deck's end keeps its little release lift.
function dropFromDeck(state: JourneyState, slope: number, ground: number) {
    const overGap = skywayProfileHeight(course(state), state.x, ground) !== null;
    state.route = 'ground';
    state.grounded = false;
    state.rollOff = true;
    state.vy = overGap ? slope * state.speed : Math.max(1.5, state.speed * 0.12);
    carriedDive(state);
}

// The lip ends under the board: leave it along its slope
// (the coyote window still allows the jump).
function leaveLip(state: JourneyState, slope: number) {
    state.grounded = false;
    state.rollOff = true;
    state.vy = Math.max(0, slope) * state.speed;
    carriedDive(state);
}
