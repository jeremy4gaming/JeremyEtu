import { speedCap, travelProfile } from '../../world-sequence.ts';
import type { RunMode } from '../../run-mode.ts';
import type { JourneyState } from '../state.ts';

export function isZen(state: JourneyState) {
    return state.mode === 'zen';
}

// Voyage and Zen hide numbers (HUD and notices); Libre is unchanged.
export function quietNumbers(mode: RunMode) {
    return mode === 'zen' || mode === 'voyage';
}

// Notice score suffix: « · +P ×M » (chain), « · +P » (direct), '' when quiet.
export function noticePoints(mode: RunMode, points: number, multiplier = 0) {
    if (quietNumbers(mode)) return '';
    return multiplier > 0 ? ` · +${points} ×${multiplier}` : ` · +${points}`;
}

export function alignmentOf(rotation: number) {
    return Math.abs(Math.atan2(Math.sin(rotation), Math.cos(rotation)));
}

export function clearAirTricks(state: JourneyState) {
    state.grabs = 0;
    state.grabPose = 0;
    state.grabRewind = 0;
    // A new air decides its spin direction afresh.
    state.spinDir = 0;
    state.stretchGrabs = 0;
}

// Live speed cap for this run (profile cap + the later Flow-mode bonus).
export function liveCap(state: JourneyState) {
    return speedCap(travelProfile(state.mode), state.speedCapBonus);
}
