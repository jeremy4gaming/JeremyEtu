import { travelProfile } from '../../WorldSequence.ts';
import { RIDER_FOOT, wingSpeed } from '../../Features.ts';
import { clearGap, obstacleContact, telegraphHazards } from '../Hazards.ts';
import { onboardFlowScan, onboardScan } from '../Onboarding.ts';
import { updateRider } from '../RiderPose.ts';
import { CHUNK_SIZE } from '../State.ts';
import type { JourneyState } from '../State.ts';
import { pathSlope } from '../Track.ts';
import { updateChunks } from '../World.ts';
import { isZen } from './common.ts';
import { tickChallenges } from './challenges.ts';
import { flushMastery } from './mastery.ts';
import { collectMemories, storyEvents } from './story.ts';
import { collectPickups } from './pickups.ts';
import { rideRail } from './rail.ts';
import { routeEvents } from './route.ts';
import { stepGround } from './ground.ts';
import { stepAirborne } from './air.ts';
import { flowStep, stormStep } from './flowStorm.ts';
import { actEvents, distanceEvents, settleCombo, speedEvents } from './progress.ts';
import { integrateTravel, stepTimers } from './travel.ts';
import { trackPress } from './press.ts';
import { cueThermal, thermalNear } from './wing.ts';
import type { SimState, StepFrame } from './types.ts';

export function step(base: JourneyState, delta: number) {
    const state = base as SimState;
    if (!state.playing || state.finished || !state.level) return;
    // Flow V3: once the storm caught the rider the run is over (the render loop
    // calls state.onStormCaught → endRun('storm')); nothing moves meanwhile.
    if (state.storm?.caught) return;
    const comboLinks = state.combo.links,
        recovering = state.wipeout > 0;
    const zen = isZen(state);
    state.runSeconds = (state.runSeconds ?? 0) + delta;
    if (state.wipeout > 0) state.wipeout = Math.max(0, state.wipeout - delta);
    trackPress(state, delta);
    const frame = moveRider(state, delta, zen);
    routeEvents(state, stepRider(state, frame));
    settleRider(state, delta);
    collectRewards(state, zen);
    settleCombo(state, delta);
    speedEvents(state);
    distanceEvents(state);
    actEvents(state, state.level);
    if (state.story) storyEvents(state);
    cueThermal(state);
    telegraphHazards(state);
    onboardScan(state);
    onboardFlowScan(state); // Flow V4 UI
    flowStep(state, delta);
    stormStep(state, delta);
    // Chain start/extend/bank/loss and wipeout start/end are rare: refresh the
    // HUD on the next frame instead of waiting for the 210 ms throttle.
    if (state.combo.links !== comboLinks || state.wipeout > 0 !== recovering) state.lastHud = 0;
}

// Travel, wing lift and the advance along the route, before any contact.
function moveRider(state: SimState, delta: number, zen: boolean): StepFrame {
    const rail = state.rail;
    const slope = rail ? rail.slope : state.grounded ? pathSlope(state, state.x) : 0;
    const profile = travelProfile(state.mode),
        capBonus = state.speedCapBonus ?? 0;
    stepTimers(state, rail, delta);
    integrateTravel(state, rail, slope, delta);
    const thermal = state.wing ? thermalNear(state, 0) : null;
    if (state.wing) state.speed = wingSpeed(state.speed, thermal !== null, delta);
    const previousX = state.x;
    state.x += state.speed * delta;
    if (Math.floor((state.x - state.speed * delta) / CHUNK_SIZE) !== Math.floor(state.x / CHUNK_SIZE))
        updateChunks(state);
    return { delta, zen, profile, capBonus, slope, previousX, thermal };
}

// Airborne, rail or grounded contact for this step. Returns the route entry to report.
function stepRider(state: SimState, frame: StepFrame): string | null {
    if (!state.grounded) return stepAirborne(state, frame);
    if (state.rail) {
        rideRail(state, frame.delta);
        return null;
    }
    return stepGround(state, frame.slope);
}

function settleRider(state: SimState, delta: number) {
    if (!state.rail) obstacleContact(state);
    if (state.gapCleared) clearGap(state);
    updateRider(state, delta);
    state.trailPool?.update(
        delta,
        state.x,
        state.rail ? state.y - RIDER_FOOT : (state.track as NonNullable<JourneyState['track']>).pathHeight
    );
}

function collectRewards(state: SimState, zen: boolean) {
    collectPickups(state, zen);
    if (state.story) collectMemories(state);
    if (state.challengeRun) tickChallenges(state); // Flow V4
    flushMastery(state);
}
