import { disposeObject } from '../../dispose.ts';
import { createFlow, flowRules } from '../../flow-mode.ts';
import { createStorm } from '../../storm.ts';
import { RIDER_SCALE } from '../../rider/rig.ts';
import { resetInput } from '../input.ts';
import { onboardingFlowMask, onboardingMask } from '../onboarding.ts';
import { resetVfx } from '../feedback.ts';
import { updateRider } from '../rider-pose.ts';
import type { JourneyState } from '../state.ts';
import { terrainHeight } from '../track.ts';
import { updateChunks } from '../world.ts';
import { drawRunChallenges } from './challenges.ts';
import { LIBRE_START_SPEED } from './constants.ts';
import { updateDifficulty } from './route.ts';
import { freshRun } from './run.ts';
import { tellStory } from './story.ts';

/** A new run, at the start of the level: the mode, the level and the save complete what every run starts with. */
export function resetPlayer(state: JourneyState) {
    resetInput(state);
    Object.assign(state, freshRun());
    state.y = terrainHeight(state, state.x) + 0.45;
    if (state.mode === 'libre') state.speed = LIBRE_START_SPEED;
    state.flow = createFlow(flowRules(state.mode).enabled);
    state.storm = createStorm(state.mode === 'libre', state.x);
    const save = state.metaBridge?.save ?? null;
    state.onboard = onboardingMask(save, state.mode);
    state.onboardFlow = onboardingFlowMask(save, state.mode);
    updateDifficulty(state);
    drawRunChallenges(state);
    tellStory(state);
    resetVisuals(state);
}

function resetVisuals(state: JourneyState) {
    for (const ring of [state.landingPulse, state.pickupConfirmation]) {
        if (!ring) continue;
        ring.material.opacity = 0;
        ring.visible = false;
    }
    state.rider?.scale.setScalar(RIDER_SCALE);
    state.trailPool?.clear();
    resetVfx(state);
    for (const chunk of state.chunks.values()) disposeObject(chunk);
    state.chunks.clear();
    updateChunks(state);
    updateRider(state, 0);
}
