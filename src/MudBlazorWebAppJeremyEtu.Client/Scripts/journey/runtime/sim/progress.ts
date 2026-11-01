import { actLayout, worldAct } from '../../WorldSequence.ts';
import { bankCombo, comboActive, tickCombo } from '../../Combo.ts';
import { musicAccent, musicSting, playSfx } from '../Audio.ts';
import { announce } from '../Feedback.ts';
import { saveBest } from '../Hud.ts';
import { course } from '../Track.ts';
import type { JourneyLevel, JourneyState } from '../State.ts';
import { isZen, quietNumbers } from './common.ts';
import { emit } from './events.ts';
import { updateDifficulty } from './route.ts';
import type { SimState } from './types.ts';

const SPEED_PEAKS = Object.freeze([16, 20, 24]);
const HIGH_PER_ACT = 5,
    LOW_PER_ACT = 3; // World.buildChunk reward lines per act

// Grounded time without a new trick closes the chain and banks it. Chains
// only open on a trick, so the notice/SFX always follows a player trick.
// A rail holds the grace (Combo pauseGrace) until the rider leaves it.
export function settleCombo(state: SimState, delta: number) {
    const hadTrick = state.combo.tricks > 0,
        tricks = state.combo.tricks;
    const banked = tickCombo(state.combo, delta, state.grounded);
    if (banked && banked.points > 0 && hadTrick) {
        state.score += banked.points;
        announce(
            state,
            quietNumbers(state.mode) ? 'COMBO RÉUSSI' : `COMBO ×${banked.multiplier} · +${banked.points}`,
            2,
            true
        );
        playSfx(state, 'comboBank', { multiplier: banked.multiplier });
        if (banked.multiplier >= 2) musicSting(state, 'comboBank');
        emit(state, 'combo:bank', {
            points: banked.points,
            multiplier: banked.multiplier,
            links: banked.links,
            tricks,
            final: false,
        });
    }
}

export function speedEvents(state: SimState) {
    const tier = state.speedTier;
    const nextPeak = SPEED_PEAKS[tier];
    const lastPeak = SPEED_PEAKS[tier - 1];
    if (nextPeak !== undefined && state.speed >= nextPeak) {
        state.speedTier = tier + 1;
        emit(state, 'speed:peak', { speed: Math.round(state.speed * 10) / 10 });
    } else if (tier > 0 && lastPeak !== undefined && state.speed < lastPeak - 1) {
        state.speedTier = tier - 1;
    }
}

// Distance marks every 100 u and the 500 u milestones (score and notice).
export function distanceEvents(state: SimState) {
    const hundred = Math.floor(state.x / 100);
    if (hundred > state.lastDistanceMark) {
        state.lastDistanceMark = hundred;
        emit(state, 'distance', { meters: hundred * 100 });
    }
    const milestone = Math.floor(state.x / 500);
    if (milestone > state.lastMilestone) {
        state.lastMilestone = milestone;
        const zen = isZen(state);
        const bonus = zen ? 0 : 300;
        state.score += bonus;
        if (!zen) saveBest(state);
        announce(state, quietNumbers(state.mode) ? 'LE CHEMIN CONTINUE' : `${milestone * 500} MÈTRES · +300`, 1);
        playSfx(state, 'milestone');
        emit(state, 'milestone', { meters: milestone * 500, bonus });
    }
}

// Act change: the previous act's report (forks only), difficulty, the act notice.
export function actEvents(state: SimState, level: JourneyLevel) {
    // Voyage: the segment's own act mood (global index), Libre/Zen: the level's.
    const act = state.sequence ? state.sequence.actAt(state.x) : worldAct(level.id, state.x);
    if (act.index > state.lastAct) {
        const stats = state.actStats;
        // Flow V2: an act without a fork offers no route choice: it reports
        // nothing and its stats carry into the next act (route streaks survive).
        if (actLayout(course(state), state.lastAct)?.fork) {
            emit(state, 'act:end', {
                index: state.lastAct,
                skyway: stats.skyway,
                skywayTricks: stats.skywayTricks,
                highTaken: stats.highTaken,
                highTotal: HIGH_PER_ACT,
                lowTaken: stats.lowTaken,
                lowTotal: LOW_PER_ACT,
                lowComplete: stats.lowTaken >= LOW_PER_ACT,
            });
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
        emit(state, 'act:enter', { index: act.index, name: act.name, variant: act.variant });
    }
}

// Ending a run commits a live chain; a recovery ends quietly. The result card
// shows what was banked (state.finalCombo -> Update payload).
export function bankLiveCombo(base: JourneyState) {
    const state = base as SimState;
    if (comboActive(state.combo)) {
        const tricks = state.combo.tricks;
        const banked = bankCombo(state.combo);
        state.score += banked.points;
        if (banked.points > 0) {
            state.finalCombo = { multiplier: banked.multiplier, points: banked.points };
            playSfx(state, 'comboBank', { multiplier: banked.multiplier });
        }
        emit(state, 'combo:bank', {
            points: banked.points,
            multiplier: banked.multiplier,
            links: banked.links,
            tricks,
            final: true,
        });
    }
}
