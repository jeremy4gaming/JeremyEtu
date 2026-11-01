import { speedCap, travelProfile } from '../../WorldSequence.ts';
import type { JourneyState, RunMode } from '../State.ts';
import type { SimRunStats, SimState } from './types.ts';

export function isZen(state: SimState) {
    return state.mode === 'zen';
}

// ISS-030: Voyage and Zen hide numbers (HUD and notices); Libre is unchanged.
export function quietNumbers(mode: RunMode) {
    return mode === 'zen' || mode === 'voyage';
}

// Notice score suffix: « · +P ×M » (chain), « · +P » (direct), '' when quiet.
export function noticePoints(mode: RunMode, points: number, multiplier = 0) {
    if (quietNumbers(mode)) return '';
    return multiplier > 0 ? ` · +${points} ×${multiplier}` : ` · +${points}`;
}

export function runStatsOf(state: JourneyState): SimRunStats | null {
    return state.runStats as SimRunStats | null;
}

export function alignmentOf(rotation: number) {
    return Math.abs(Math.atan2(Math.sin(rotation), Math.cos(rotation)));
}

export function clearAirTricks(state: SimState) {
    state.grabs = 0;
    state.grabPose = 0;
    state.grabRewind = 0;
    // Flow V3: a new air decides its spin direction afresh.
    state.spinDir = 0;
    state.stretchGrabs = 0;
}

// Live speed cap for this run (profile cap + the later Flow-mode bonus).
export function liveCap(state: SimState) {
    return speedCap(travelProfile(state.mode), state.speedCapBonus ?? 0);
}
