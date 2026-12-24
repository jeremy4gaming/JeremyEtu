import { actLayout, worldAct } from '../../world-sequence.ts';
import { bankCombo, comboActive, tickCombo, type ComboBank } from '../../combo.ts';
import { musicAccent, musicSting, playSfx } from '../audio.ts';
import { announce } from '../feedback.ts';
import { keepDistance } from '../best.ts';
import { course } from '../track.ts';
import type { JourneyLevel, JourneyState } from '../state.ts';
import { isZen, quietNumbers } from './common.ts';
import { emit } from './events.ts';
import { updateDifficulty } from './route.ts';

const SPEED_PEAKS = Object.freeze([16, 20, 24]);
/** Relics of the lower way along a fork (world/chunks.ts). */
const LOW_PER_ACT = 3;

// Grounded time without a new trick closes the chain and banks it. Chains
// only open on a trick, so the notice/SFX always follows a player trick.
// A rail holds the grace (Combo pauseGrace) until the rider leaves it.
export function settleCombo(state: JourneyState, delta: number) {
    const { tricks } = state.combo;
    const banked = tickCombo(state.combo, delta, state.grounded);
    if (!banked || banked.points === 0 || tricks === 0) return;
    const { multiplier, points } = banked;
    announce(state, quietNumbers(state.mode) ? 'COMBO RÉUSSI' : `COMBO ×${multiplier} · +${points}`, 2, true);
    if (multiplier >= 2) musicSting(state, 'comboBank');
    bank(state, banked, tricks);
}

/** The end of the run banks the chain under way. */
export function bankLiveCombo(state: JourneyState) {
    if (!comboActive(state.combo)) return;
    const { tricks } = state.combo;
    const banked = bankCombo(state.combo);
    if (banked.points === 0) return;
    state.finalCombo = banked;
    bank(state, banked, tricks);
}

function bank(state: JourneyState, banked: ComboBank, tricks: number) {
    state.score += banked.points;
    state.bestCombo = Math.max(state.bestCombo, banked.multiplier);
    playSfx(state, 'comboBank', { multiplier: banked.multiplier });
    emit(state, { type: 'combo:bank', ...banked, tricks });
}

export function speedEvents(state: JourneyState) {
    const tier = state.speedTier;
    const nextPeak = SPEED_PEAKS[tier];
    const lastPeak = SPEED_PEAKS[tier - 1];
    if (nextPeak !== undefined && state.speed >= nextPeak) {
        state.speedTier = tier + 1;
        emit(state, { type: 'speed:peak', speed: Math.round(state.speed * 10) / 10 });
    } else if (tier > 0 && lastPeak !== undefined && state.speed < lastPeak - 1) {
        state.speedTier = tier - 1;
    }
}

// Distance marks every 100 u and the 500 u milestones (score and notice).
export function distanceEvents(state: JourneyState) {
    const hundred = Math.floor(state.x / 100);
    if (hundred > state.lastDistanceMark) {
        state.lastDistanceMark = hundred;
        emit(state, { type: 'distance', meters: hundred * 100 });
    }
    const milestone = Math.floor(state.x / 500);
    if (milestone > state.lastMilestone) {
        state.lastMilestone = milestone;
        const zen = isZen(state);
        const bonus = zen ? 0 : 300;
        state.score += bonus;
        keepDistance(state);
        announce(state, quietNumbers(state.mode) ? 'LE CHEMIN CONTINUE' : `${milestone * 500} MÈTRES · +300`, 1);
        playSfx(state, 'milestone');
        emit(state, { type: 'milestone', meters: milestone * 500, bonus });
    }
}

// Act change: the previous act's report (forks only), difficulty, the act notice.
export function actEvents(state: JourneyState, level: JourneyLevel) {
    // Voyage: the segment's own act mood (global index), Libre/Zen: the level's.
    const act = state.sequence ? state.sequence.actAt(state.x) : worldAct(level.id, state.x);
    if (act.index > state.lastAct) {
        const stats = state.actStats;
        // An act without a fork offers no route choice: it reports
        // nothing and its stats carry into the next act (route streaks survive).
        if (actLayout(course(state), state.lastAct)?.fork) {
            const { skyway, skywayTricks, highTaken, lowTaken } = stats;
            const lowComplete = lowTaken >= LOW_PER_ACT;
            emit(state, { type: 'act:end', index: state.lastAct, skyway, skywayTricks, highTaken, lowComplete });
            stats.skyway = state.route === 'skyway';
            stats.skywayTricks = 0;
            stats.highTaken = 0;
            stats.lowTaken = 0;
        }
        state.lastAct = act.index;
        updateDifficulty(state);
        if (state.highPickupAct !== act.index) state.highPickups = 0;
        announce(state, `NOUVEL HORIZON · ${act.name.toUpperCase()}`);
        musicAccent(state);
        playSfx(state, 'act');
        emit(state, { type: 'act:enter', index: act.index, name: act.name });
    }
}
