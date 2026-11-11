import { wipeoutSpeed, WIPEOUT_DURATION, tumbleSpan, loseCombo } from '../../Combo.ts';
import { flowBreak } from '../../FlowMode.ts';
import { surgeStorm } from '../../Storm.ts';
import { travelProfile } from '../../WorldSequence.ts';
import { landingFeedback, announce } from '../Feedback.ts';
import { musicSting, playSfx } from '../Audio.ts';
import { resetInput } from '../Input.ts';
import { isZen } from './common.ts';
import { emit } from './events.ts';
import { stormSurge } from './scoring.ts';
import type { SimState } from './types.ts';

// Severe landing: recoverable, never a game over. The chain is lost, speed drops
// (above the travel floor), the rider tumbles to upright in updateRider and jump
// input is refused until the recovery ends. Held input is dropped, so a key or
// finger still down afterwards cannot launch without a fresh press. Zen: the
// tumble stays, nothing is lost.
// Flow V2: hazards pass `keep` (speed × keep, never under the run's floor) and
// a `cause` ('chasm' | 'rock' | 'pillar', added to the wipeout payload).
export function startWipeout(state: SimState, ground: number, keep: number | null = null, cause: string | null = null) {
    const zen = isZen(state);
    const lost = zen ? { points: 0, multiplier: 1, links: 0 } : loseCombo(state.combo);
    landingFeedback(state, 'wipeout', ground);
    if (!zen)
        state.speed =
            keep === null ? wipeoutSpeed(state.speed) : Math.max(travelProfile(state.mode).floor, state.speed * keep);
    const angle = Math.atan2(Math.sin(state.rotation), Math.cos(state.rotation));
    state.wipeout = WIPEOUT_DURATION;
    state.wipeoutAngle = angle;
    state.wipeoutSpan = tumbleSpan(angle);
    resetInput(state);
    state.holdTime = 0;
    const label = cause === 'chasm' ? 'DANS LE RAVIN' : cause ? 'OBSTACLE' : 'CHUTE';
    announce(state, lost.links ? `${label} · COMBO PERDU · ON SE RELÈVE` : `${label} · ON SE RELÈVE`, 2);
    // The wipeout cue already carries the loss; no separate comboLost on this step.
    playSfx(state, 'wipeout', cause ? { cause } : undefined); // Flow V4 audio: rock / chasm impacts
    musicSting(state, 'wipeout');
    const payload: Record<string, unknown> = {
        lost: { points: lost.points, multiplier: lost.multiplier, links: lost.links },
    };
    if (cause) payload['cause'] = cause;
    emit(state, 'wipeout', payload);
    if (lost.links)
        emit(state, 'combo:lost', {
            points: lost.points,
            multiplier: lost.multiplier,
            links: lost.links,
            cause: 'wipeout',
        });
    // Flow V3: a wipeout collapses the gauge and ends Flow (flow:end is emitted
    // with the step's other Flow events, in STEP_ORDER); the storm surges.
    if (state.flow && flowBreak(state.flow, 'wipeout')) state.flowEndPending = 'wipeout';
    if (state.storm) surgeStorm(state.storm, stormSurge(state).wipeout, state.x);
}
