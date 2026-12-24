import { required } from '../../../shared/required.ts';
import { forkAt } from '../../world-sequence.ts';
import {
    chainCallout,
    comboActive,
    comboMultiplier,
    comboTrick,
    styleCombo,
    trickName,
    STYLE,
    type ComboBank,
    type ComboLossCause,
    type StyleSource,
    type TrickResult,
} from '../../combo.ts';
import { flowGain, flowRules, FLOW_GAIN } from '../../flow-mode.ts';
import { pushStorm, surgeStorm, type StormParams } from '../../storm.ts';
import { course } from '../track.ts';
import { playSfx } from '../audio.ts';
import { isZen, quietNumbers } from './common.ts';
import { emit } from './events.ts';
import type { RunMode } from '../../run-mode.ts';
import type { JourneyState } from '../state.ts';

const QUIET_GRABS = Object.freeze(['', 'SAISIE', 'DOUBLE SAISIE', 'TRIPLE SAISIE']);

/** How the listeners hear of each one. */
const TOLD = {
    flip: { kind: 'flip', direction: 'front', variant: null },
    reverse: { kind: 'flip', direction: 'back', variant: null },
    grab: { kind: 'grab', direction: null, variant: null },
    stretch: { kind: 'grab', direction: null, variant: 'stretch' },
    grind: { kind: 'grind', direction: null, variant: null },
    cadence: { kind: 'cadence', direction: null, variant: null },
} as const;

/** A trick that counts: for the gauge, for the storm, for the best one of the run, and for all who listen. */
export function creditTrick(
    state: JourneyState,
    trick: keyof typeof TOLD,
    turns: number,
    name: string,
    result: TrickResult | null
) {
    const { flow, storm, runStats, route, x } = state;
    const points = result?.points ?? 0;
    const more = Math.max(0, turns - 1);
    flowGain(flow, FLOW_GAIN[trick] + more * FLOW_GAIN.turn);
    pushBack(state, storm.params.push.trick + more * storm.params.push.turn);
    const best = runStats.bestTrick;
    if (!best || points > best.points || (points === best.points && turns > best.turns))
        runStats.bestTrick = { name, turns, points };
    if (route === 'skyway') state.actStats.skywayTricks++;
    const fork = forkAt(course(state), x);
    const inPassage = fork !== null && x >= fork.start && x <= fork.end;
    const multiplier = result?.multiplier ?? 0;
    emit(state, { type: 'trick', ...TOLD[trick], name, turns, points, multiplier, route, inPassage });
}

// Named label of one air (upper case). back: the spin turned backward;
// stretches: grabs of the air that were « tendues ». Voyage / Zen: words only.
export function trickLabel(turns: number, grabs: number, mode: RunMode, back = false, stretches = 0) {
    const quiet = quietNumbers(mode);
    if (turns > 0) {
        let label = trickName(back ? 'reverse' : 'flip', turns, grabs > 0, quiet).toUpperCase();
        if (grabs > 1) label += quiet ? ' · SAISIES MULTIPLES' : ` · SAISIE ×${grabs}`;
        return label;
    }
    if (grabs <= 0) return '';
    if (grabs === 1) return stretches > 0 ? 'SAISIE TENDUE' : 'SAISIE';
    const label = quiet
        ? grabs > 3
            ? 'SAISIES EN CASCADE'
            : required(QUIET_GRABS[grabs], 'saisie silencieuse')
        : `SAISIE ×${grabs}`;
    return stretches > 0 ? `${label} · TENDUE` : label;
}

/** Good play: the storm falls back. */
export function pushBack(state: JourneyState, meters: number) {
    pushStorm(state.storm, meters, state.x, state.runSeconds);
}

/** A mistake: the storm surges. */
export function surge(state: JourneyState, mistake: keyof StormParams['surge']) {
    surgeStorm(state.storm, state.storm.params.surge[mistake], state.x);
}

// Trick points × 2 during Flow in Libre (FLOW_RULES score), else × 1.
export function flowScale(state: JourneyState) {
    const flow = state.flow;
    return flow.active ? flowRules(state.mode).score : 1;
}

// A style source (STYLE of combo.ts: perfect / boost / hazard / close). A
// live chain takes a capped style link; outside a chain hazards score
// directly (Libre / Voyage), the rest only feeds the gauge and the storm.
export function creditStyle(state: JourneyState, source: StyleSource) {
    if (isZen(state)) return 0;
    const scale = flowScale(state);
    const multiplier = styleCombo(state.combo, source, scale);
    if (multiplier === 0 && (source === 'hazard' || source === 'close'))
        state.score += Math.round(STYLE[source].points * scale);
    flowGain(state.flow, FLOW_GAIN[source]);
    // Speed gained on a landing is its own reward: the storm only answers the other ones.
    if (source !== 'boost') pushBack(state, state.storm.params.push[source]);
    return multiplier;
}

export function setCallout(state: JourneyState, text: string, points: number) {
    if (text) state.trickCallout = { text, t: state.runSeconds, points };
}

/** The chain lost to a late grab or to a hard landing. */
export function announceComboLost(state: JourneyState, lost: ComboBank, cause: ComboLossCause) {
    playSfx(state, 'comboLost');
    emit(state, { type: 'combo:lost', ...lost, cause });
}

interface AirScore {
    points: number;
    variety: boolean;
    skyway: boolean;
    scale: number;
}

function addTrick(score: AirScore, result: { points: number; variety: boolean } | null) {
    if (!result) return;
    score.points += result.points;
    score.variety ||= result.variety;
}

function scoreFlip(state: JourneyState, score: AirScore, turns: number, back: boolean, grabs: number) {
    const spin = back ? 'reverse' : 'flip';
    const result = isZen(state)
        ? null
        : comboTrick(state.combo, spin, { turns, skyway: score.skyway, scale: score.scale });
    score.skyway = false;
    addTrick(score, result);
    const name = trickName(spin, turns, grabs > 0, quietNumbers(state.mode));
    creditTrick(state, spin, turns, name, result);
}

function scoreGrab(state: JourneyState, score: AirScore, kind: 'grab' | 'stretch') {
    const result = isZen(state) ? null : comboTrick(state.combo, kind, { skyway: score.skyway, scale: score.scale });
    score.skyway = false;
    addTrick(score, result);
    creditTrick(state, kind, 0, trickName(kind), result);
}

function scoreFlipGrab(state: JourneyState, score: AirScore) {
    const bonus = comboTrick(state.combo, 'flipGrab', { scale: score.scale });
    if (bonus) score.points += bonus.points;
    flowGain(state.flow, FLOW_GAIN.flipGrab);
}

// Named chain callout (or the plain chain count); « VARIÉTÉ » only when a new
// kind joins a chain that was already live.
function scoreChain(state: JourneyState, score: AirScore, label: string, live: boolean) {
    const callout = isZen(state) ? null : chainCallout(state.combo, score.scale);
    let text = label;
    if (callout) {
        score.points += callout.bonus;
        if (callout.special) {
            flowGain(state.flow, FLOW_GAIN.named);
            pushBack(state, state.storm.params.push.named);
        }
        text += ` · ${callout.special ? callout.name.toUpperCase() : quietNumbers(state.mode) ? 'ENCHAÎNEMENT' : `ENCHAÎNEMENT ×${callout.count}`}`;
        playSfx(state, 'chain', { count: callout.count, special: !!callout.special }); // Audio
    }
    if (score.variety && live && !callout?.special) text += ' · VARIÉTÉ';
    return text;
}

// Flip then grabs of a clean landing, per the Combo call contract (the skyway
// link rides on exactly one trick).
export function scoreAirTricks(state: JourneyState, turns: number, grabs: number, skyway: boolean) {
    const zen = isZen(state),
        combo = state.combo;
    const live = comboActive(combo);
    const scale = flowScale(state);
    const back = turns > 0 && state.spinDir > 0;
    const stretches = Math.min(grabs, state.stretchGrabs);
    const score: AirScore = { points: 0, variety: false, skyway, scale };
    if (turns > 0) scoreFlip(state, score, turns, back, grabs);
    for (let grab = 0; grab < grabs; grab++) scoreGrab(state, score, grab < stretches ? 'stretch' : 'grab');
    if (turns > 0 && grabs > 0 && !zen) scoreFlipGrab(state, score);
    const label = scoreChain(state, score, trickLabel(turns, grabs, state.mode, back, stretches), live);
    setCallout(state, label, score.points);
    return { points: score.points, label, multiplier: zen ? 0 : comboMultiplier(combo) };
}
