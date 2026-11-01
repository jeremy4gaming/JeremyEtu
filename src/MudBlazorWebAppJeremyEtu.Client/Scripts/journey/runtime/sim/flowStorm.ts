import { comboActive, comboMultiplier } from '../../Combo.ts';
import { flowCapBonus, flowRules, flowTick } from '../../FlowMode.ts';
import { pushStorm, updateStorm, STORM_EVENT } from '../../Storm.ts';
import { announce } from '../Feedback.ts';
import { quietNumbers, runStatsOf } from './common.ts';
import { emit } from './events.ts';
import { stormPush } from './scoring.ts';
import type { SimState } from './types.ts';

const STORM_TEXT: readonly [string, string, string] = Object.freeze([
    '',
    'LA TEMPÊTE APPROCHE',
    'LA TEMPÊTE GAGNE DU TERRAIN · FIGURES !',
]);

// --- Flow V2 (WorldGenerationAgent): hazards -------------------------------
export function flowStep(state: SimState, delta: number) {
    const flow = state.flow;
    if (!flow) return;
    const multiplier = comboActive(state.combo) ? comboMultiplier(state.combo) : 0;
    const runStats = runStatsOf(state);
    if (runStats && multiplier > runStats.maxMultiplier) runStats.maxMultiplier = multiplier;
    if (state.flowEndPending) {
        emit(state, 'flow:end', { reason: state.flowEndPending, seconds: flow.seconds, count: flow.count });
        state.flowEndPending = null;
        state.speedCapBonus = 0;
    }
    if (!flow.enabled) return;
    const level = flow.level;
    const edge = flowTick(flow, delta, multiplier);
    const rules = flowRules(state.mode);
    state.speedCapBonus = flowCapBonus(flow, rules);
    flowEdgeEvents(state, flow, edge, level, multiplier);
}

// The Flow start / timeout end / level-up notices and events of this step.
function flowEdgeEvents(
    state: SimState,
    flow: NonNullable<SimState['flow']>,
    edge: 'start' | 'end' | null,
    level: number,
    multiplier: number
) {
    const scoreRule = flowRules(state.mode).score;
    if (edge === 'start') {
        const currentStats = runStatsOf(state);
        if (currentStats) currentStats.flows = flow.count;
        if (state.storm) pushStorm(state.storm, stormPush(state).flowStart, state.x, state.runSeconds);
        announce(state, scoreRule > 1 && !quietNumbers(state.mode) ? `FLOW · POINTS ×${scoreRule}` : 'FLOW', 2);
        // Flow V4 audio: the rising sting and Flow layer play from Audio.js (flow:start).
        emit(state, 'flow:start', { level: flow.level, trigger: flow.trigger, count: flow.count, multiplier });
    } else if (edge === 'end') {
        announce(state, 'LE FLOW RETOMBE', 1);
        emit(state, 'flow:end', { reason: 'timeout', seconds: flow.seconds, count: flow.count });
    } else if (flow.active && flow.level > level) {
        announce(state, flow.level >= 3 ? 'FLOW ABSOLU' : 'FLOW INTENSE', 1);
    }
}

// Libre storm, once per step: advance, telegraph, catch.
export function stormStep(state: SimState, delta: number) {
    const storm = state.storm;
    if (!storm?.enabled) return;
    const code = updateStorm(
        storm,
        delta,
        state.x,
        state.speed,
        state.runSeconds,
        state.difficultyTier ?? 0,
        state.flow?.active === true
    );
    if (code === STORM_EVENT.none) return;
    if (code === STORM_EVENT.caught) {
        const runStats = runStatsOf(state);
        if (runStats) runStats.endReason = 'storm';
        announce(state, 'LA TEMPÊTE T\u2019A RATTRAPÉE', 2);
        // Flow V4 audio: the engulf cue plays from Audio.js (storm:caught).
        emit(state, 'storm:caught', { seconds: state.runSeconds, distance: Math.floor(state.x) });
        return;
    }
    if (code === STORM_EVENT.calm) {
        announce(state, 'LA TEMPÊTE RECULE', 1);
        emit(state, 'storm:warn', { level: 0, gap: Math.round(storm.gap), danger: storm.danger, lastChance: false });
        return;
    }
    const last = code === STORM_EVENT.lastChance;
    announce(
        state,
        last ? 'DERNIÈRE CHANCE · FILEZ, FIGUREZ !' : (STORM_TEXT[storm.warn] ?? STORM_TEXT[2]),
        last || storm.warn >= 2 ? 2 : 1
    );
    emit(state, 'storm:warn', {
        level: storm.warn,
        gap: Math.round(storm.gap),
        danger: storm.danger,
        lastChance: last,
    });
}
