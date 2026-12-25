import { comboActive, comboMultiplier } from '../../combo.ts';
import { flowCapBonus, flowRules, flowTick } from '../../flow-mode.ts';
import { updateStorm, STORM_EVENT } from '../../storm.ts';
import { announce } from '../feedback.ts';
import { emit } from './events.ts';
import { pushBack } from './scoring.ts';
import type { JourneyState } from '../state.ts';

const STORM_TEXT: readonly [string, string, string] = Object.freeze([
    '',
    'La tempête approche',
    'La tempête gagne du terrain · figures !',
]);

/** The gauge, then what starts, deepens or ends Flow. */
export function flowStep(state: JourneyState, delta: number) {
    const { flow, combo } = state;
    if (!flow.enabled) return;
    const { level } = flow;
    const rules = flowRules(state.mode);
    const edge = flowTick(flow, delta, comboActive(combo) ? comboMultiplier(combo) : 0);
    state.speedCapBonus = flowCapBonus(flow, rules);
    if (edge === 'start') {
        pushBack(state, state.storm.params.push.flowStart);
        announce(state, rules.score > 1 ? `Flow · points ×${rules.score}` : 'Flow', 2);
        emit(state, { type: 'flow:start' });
    } else if (edge === 'end') {
        announce(state, 'Le Flow retombe', 1);
        emit(state, { type: 'flow:end', reason: 'timeout', seconds: flow.seconds });
    } else if (flow.active && flow.level > level) {
        announce(state, flow.level >= 3 ? 'Flow absolu' : 'Flow intense', 1);
    }
}

// Libre storm, once per step: it rises, comes closer, catches.
export function stormStep(state: JourneyState, delta: number) {
    const storm = state.storm;
    if (!storm.enabled) return;
    const code = updateStorm(
        storm,
        delta,
        state.x,
        state.speed,
        state.runSeconds,
        state.difficultyTier,
        state.flow.active
    );
    if (code === STORM_EVENT.none) return;
    if (code === STORM_EVENT.start) {
        announce(state, 'La tempête se lève', 1);
        return;
    }
    if (code === STORM_EVENT.caught) {
        announce(state, 'La tempête te rattrape', 2);
        emit(state, { type: 'storm:caught' });
        return;
    }
    if (code === STORM_EVENT.calm) {
        announce(state, 'La tempête recule', 1);
        emit(state, { type: 'storm:warn', level: 0, lastChance: false });
        return;
    }
    const last = code === STORM_EVENT.lastChance;
    announce(
        state,
        last ? 'Dernière chance · file, tente une figure !' : (STORM_TEXT[storm.warn] ?? STORM_TEXT[2]),
        last || storm.warn >= 2 ? 2 : 1
    );
    emit(state, { type: 'storm:warn', level: storm.warn, lastChance: last });
}
