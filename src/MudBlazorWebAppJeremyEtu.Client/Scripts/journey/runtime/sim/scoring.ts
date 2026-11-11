import { required } from '../../../shared/required.ts';
import { forkAt } from '../../WorldSequence.ts';
import { chainCallout, comboActive, comboMultiplier, comboTrick, styleCombo, trickName, STYLE } from '../../Combo.ts';
import { flowGain, flowRules, FLOW_GAIN } from '../../FlowMode.ts';
import { pushStorm, STORM } from '../../Storm.ts';
import { course } from '../Track.ts';
import { playSfx } from '../Audio.ts';
import { isZen, quietNumbers, runStatsOf } from './common.ts';
import { emit } from './events.ts';
import type { RunMode } from '../State.ts';
import type { SimState } from './types.ts';

const FLOW_GAIN_BY = FLOW_GAIN as Readonly<Record<string, number | undefined>>;
const QUIET_GRABS = Object.freeze(['', 'SAISIE', 'DOUBLE SAISIE', 'TRIPLE SAISIE']);

// Flow V3: `extra` (optional) adds direction ('front' | 'back'), name and
// variant ('stretch') to the contract fields; kind stays in the v1 set.
export function emitTrick(
    state: SimState,
    kind: string,
    turns: number,
    points: number,
    multiplier: number,
    name: string | null = null,
    direction: string | null = null,
    variant: string | null = null
) {
    const fork = forkAt(course(state), state.x);
    if (state.route === 'skyway') state.actStats.skywayTricks++;
    const payload: Record<string, unknown> = {
        kind,
        turns,
        route: state.route,
        inPassage: fork !== null && state.x >= fork.start && state.x <= fork.end,
        points,
        multiplier,
    };
    if (name) payload['name'] = name;
    if (direction) payload['direction'] = direction;
    if (variant) payload['variant'] = variant;
    emit(state, 'trick', payload);
}

// Flow V3 named label of one air (upper case). back: the spin turned backward;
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

// Flow V3: the storm's push / surge table (Storm.STORM, or a tuning copy).
export function stormPush(state: SimState) {
    return (state.storm?.params ?? STORM).push;
}
export function stormSurge(state: SimState) {
    return (state.storm?.params ?? STORM).surge;
}

// Flow V3: trick points × 2 during Flow in Libre (FLOW_RULES score), else × 1.
export function flowScale(state: SimState) {
    const flow = state.flow;
    return flow?.active ? flowRules(state.mode).score : 1;
}

// Flow V3: a landed trick feeds the gauge, pushes the storm back, counts in
// the run stats (best trick by points) and becomes the HUD callout.
export function creditTrick(state: SimState, kind: string, turns: number, points: number, name: string) {
    const extra = Math.max(0, turns - 1);
    if (state.flow) flowGain(state.flow, (FLOW_GAIN_BY[kind] ?? 0) + extra * FLOW_GAIN.turn);
    if (state.storm)
        pushStorm(state.storm, stormPush(state).trick + extra * stormPush(state).turn, state.x, state.runSeconds);
    const stats = runStatsOf(state);
    if (!stats) return;
    stats.tricks++;
    const best = stats.bestTrick;
    if (!best || points > best.points || (points === best.points && turns > best.turns)) {
        stats.bestTrick = { name, kind, turns, points };
    }
}

// Flow V3: a style source (Combo.STYLE: perfect / boost / hazard / close). A
// live chain takes a capped style link; outside a chain hazards score
// directly (Libre / Voyage), the rest only feeds the gauge and the storm.
export function creditStyle(state: SimState, source: 'perfect' | 'boost' | 'hazard' | 'close') {
    if (isZen(state)) return 0;
    const scale = flowScale(state);
    let multiplier = styleCombo(state.combo, source, scale);
    if (!multiplier && (source === 'hazard' || source === 'close')) {
        state.score += Math.round(required(STYLE[source], 'STYLE[source]').points * scale);
        multiplier = 0;
    }
    if (state.flow) flowGain(state.flow, FLOW_GAIN_BY[source] ?? 0);
    if (state.storm)
        pushStorm(
            state.storm,
            (stormPush(state) as Readonly<Record<string, number | undefined>>)[source] ?? 0,
            state.x,
            state.runSeconds
        );
    return multiplier;
}

export function setCallout(state: SimState, text: string, points: number) {
    const callout = state.trickCallout;
    if (!callout || !text) return;
    callout.text = text;
    callout.t = state.runSeconds ?? 0;
    callout.points = points;
}

// Combo lost to a late grab or a hard landing: its sting and the contract event.
export function announceComboLost(
    state: SimState,
    lost: { points: number; multiplier: number; links: number },
    cause: string
) {
    playSfx(state, 'comboLost');
    emit(state, 'combo:lost', {
        points: lost.points,
        multiplier: lost.multiplier,
        links: lost.links,
        cause,
    });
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

function scoreFlip(state: SimState, score: AirScore, turns: number, back: boolean, grabs: number) {
    const spin = back ? 'reverse' : 'flip';
    const result = isZen(state)
        ? null
        : comboTrick(state.combo, spin, { turns, skyway: score.skyway, scale: score.scale });
    score.skyway = false;
    addTrick(score, result);
    const name = trickName(spin, turns, grabs > 0, quietNumbers(state.mode));
    emitTrick(state, 'flip', turns, result?.points ?? 0, result?.multiplier ?? 0, name, back ? 'back' : 'front');
    creditTrick(state, spin, turns, result?.points ?? 0, name);
}

function scoreGrab(state: SimState, score: AirScore, kind: 'grab' | 'stretch') {
    const result = isZen(state) ? null : comboTrick(state.combo, kind, { skyway: score.skyway, scale: score.scale });
    score.skyway = false;
    addTrick(score, result);
    const name = trickName(kind);
    emitTrick(
        state,
        'grab',
        0,
        result?.points ?? 0,
        result?.multiplier ?? 0,
        name,
        null,
        kind === 'stretch' ? 'stretch' : null
    );
    creditTrick(state, kind, 0, result?.points ?? 0, name);
}

function scoreFlipGrab(state: SimState, score: AirScore) {
    const bonus = comboTrick(state.combo, 'flipGrab', { scale: score.scale });
    if (bonus) score.points += bonus.points;
    if (state.flow) flowGain(state.flow, FLOW_GAIN.flipGrab);
}

// Named chain callout (or the plain chain count); « VARIÉTÉ » only when a new
// kind joins a chain that was already live.
function scoreChain(state: SimState, score: AirScore, label: string, live: boolean) {
    const callout = isZen(state) ? null : chainCallout(state.combo, score.scale);
    let text = label;
    if (callout) {
        score.points += callout.bonus;
        if (callout.special) {
            if (state.flow) flowGain(state.flow, FLOW_GAIN.named);
            if (state.storm) pushStorm(state.storm, stormPush(state).named, state.x, state.runSeconds);
        }
        text += ` · ${callout.special ? callout.name.toUpperCase() : quietNumbers(state.mode) ? 'ENCHAÎNEMENT' : `ENCHAÎNEMENT ×${callout.count}`}`;
        playSfx(state, 'chain', { count: callout.count, special: !!callout.special }); // Flow V4 audio
    }
    if (score.variety && live && !callout?.special) text += ' · VARIÉTÉ';
    return text;
}

// Flip then grabs of a clean landing, per the Combo call contract (the skyway
// link rides on exactly one trick). Emits one `trick` per scored trick.
// Flow V3: direction (state.spinDir), « tendue » grabs, the « saisi » bonus,
// named chains, Flow scale, gauge / storm credit and the HUD callout.
export function scoreAirTricks(state: SimState, turns: number, grabs: number, skyway: boolean) {
    const zen = isZen(state),
        combo = state.combo;
    const live = comboActive(combo);
    const scale = flowScale(state);
    const back = turns > 0 && state.spinDir > 0;
    const stretches = Math.min(grabs, state.stretchGrabs ?? 0);
    const score: AirScore = { points: 0, variety: false, skyway, scale };
    if (turns > 0) scoreFlip(state, score, turns, back, grabs);
    for (let grab = 0; grab < grabs; grab++) scoreGrab(state, score, grab < stretches ? 'stretch' : 'grab');
    if (turns > 0 && grabs > 0 && !zen) scoreFlipGrab(state, score);
    const label = scoreChain(state, score, trickLabel(turns, grabs, state.mode, back, stretches), live);
    setCallout(state, label, score.points);
    return { points: score.points, label, multiplier: zen ? 0 : comboMultiplier(combo) };
}
