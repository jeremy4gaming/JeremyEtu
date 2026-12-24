// The other tricks: points, fatigue, rails, and the grace of each kind.
import type { Combo, ComboKind, RailId, TrickParams, TrickResult, TrickSpec } from './types.ts';
import {
    COMBO_GRACE,
    COMBO_POINT_ROUNDING,
    COMBO_RAIL_MEMORY,
    COMBO_SEQUENCE_MEMORY,
    COMBO_VARIETY_LINKS,
    COMBO_REPEAT_FACTORS,
    ROTATION_BONUS_LINKS,
    SKYWAY_LINKS,
    TRICKS,
    VARIETY_RECOVERY,
} from './tuning.ts';
import {
    comboActive,
    comboMultiplier,
    extendCombo,
    pauseGrace,
    resumeGrace,
    rotationWeight,
    supportCombo,
} from './chain.ts';
import { required } from '../../shared/required.ts';

// A kind may carry its own ladder (spec.repeat); the last value is its floor.
function repeatFactor(spec: Readonly<TrickSpec>, repeat: number) {
    const ladder = spec.repeat ?? COMBO_REPEAT_FACTORS;
    return required(ladder[Math.min(repeat, ladder.length - 1)], 'repeat ladder');
}

function decayPoints(base: number, factor: number) {
    if (factor === 1) return base;
    return Math.round((base * factor) / COMBO_POINT_ROUNDING) * COMBO_POINT_ROUNDING;
}

function remember(list: RailId[], id: RailId) {
    list.push(id);
    if (list.length > COMBO_RAIL_MEMORY) list.shift();
}

type TrickFields = Omit<TrickResult, 'multiplier'>;

function trickResult(combo: Combo, fields: TrickFields): TrickResult {
    return { ...fields, multiplier: comboActive(combo) ? comboMultiplier(combo) : 0 };
}

// Clean turns of a rotating trick (at least 1, otherwise null); the others count as one turn.
function trickTurns(spec: Readonly<TrickSpec>, params?: TrickParams): number | null {
    if (!spec.perTurn) return 1;
    const turns = Math.floor(params?.turns ?? 0);
    return turns >= 1 ? turns : null;
}

// Tricks on a rail (grind, cadence) need the id of the rail; the cast covers the others.
function railOf(kind: ComboKind, spec: Readonly<TrickSpec>, params?: TrickParams): RailId {
    const railParam = params?.railId;
    if (spec.rail && (railParam === undefined || railParam === null)) {
        throw new TypeError(`comboTrick: "${kind}" requires params.railId`);
    }
    return railParam as RailId;
}

function trickPoints(spec: Readonly<TrickSpec>, turns: number, factor: number, params?: TrickParams) {
    const weight = spec.perTurn ? rotationWeight(turns) : 1;
    return Math.round(decayPoints((params?.points ?? spec.points) * weight, factor) * (params?.scale ?? 1));
}

function trickLinks(spec: Readonly<TrickSpec>, turns: number, variety: boolean, params?: TrickParams) {
    return (
        (params?.links ?? spec.links) * turns +
        (spec.perTurn ? ROTATION_BONUS_LINKS * (turns - 1) : 0) +
        (variety ? COMBO_VARIETY_LINKS : 0) +
        (params?.skyway ? SKYWAY_LINKS : 0)
    );
}

// Again on a known rail: a support action (grind), or nothing (cadence).
function repeatSupport(combo: Combo, kind: ComboKind, railId: RailId, repeat: number): TrickResult | null {
    if (kind === 'grind' && comboActive(combo) && combo.rails.includes(railId)) {
        // Landing again on the same rail: support only, but still on the rail.
        const before = combo.links;
        supportCombo(combo, 1);
        pauseGrace(combo);
        return trickResult(combo, {
            kind,
            trick: false,
            points: 0,
            links: combo.links - before,
            variety: false,
            repeat,
            factor: 0,
            opened: false,
        });
    }
    if (kind === 'cadence' && comboActive(combo) && combo.cadences.includes(railId)) {
        resumeGrace(combo);
        return trickResult(combo, {
            kind,
            trick: false,
            points: 0,
            links: 0,
            variety: false,
            repeat,
            factor: 0,
            opened: false,
        });
    }
    return null;
}

// A bonus goes with the tricks that it rewards: it never opens a chain and does not count as a trick (combo.tricks,
// support and style stay the same). False: there is no chain.
function addTrick(combo: Combo, spec: Readonly<TrickSpec>, opened: boolean, links: number, points: number) {
    if (spec.bonus) {
        if (opened) return false;
        combo.links += links;
        combo.pending += points;
        combo.grace = COMBO_GRACE;
        return true;
    }
    extendCombo(combo, links, points);
    return true;
}

// Fatigue: a trick that counts adds 1 to its kind and lowers the others.
function recordFatigue(combo: Combo, kind: ComboKind) {
    const { fatigue, sequence } = combo;
    for (const other in fatigue) {
        if (other !== kind) fatigue[other as ComboKind] = Math.max(0, fatigue[other as ComboKind] - VARIETY_RECOVERY);
    }
    sequence.push(kind);
    if (sequence.length > COMBO_SEQUENCE_MEMORY) sequence.shift();
}

function recordRail(combo: Combo, kind: ComboKind, railId: RailId) {
    if (kind === 'grind') {
        remember(combo.rails, railId);
        combo.rail = railId;
        combo.railAccrued = 0;
    } else if (kind === 'cadence') {
        remember(combo.cadences, railId);
    }
}

function applyGrace(combo: Combo, spec: Readonly<TrickSpec>) {
    if (spec.grace === 'hold') pauseGrace(combo);
    else if (spec.grace === 'release') resumeGrace(combo);
}

// Widened trick. kind: 'flip' | 'grab' | 'grind' | 'cadence'
// | 'reverse' | 'stretch' | 'flipGrab'.
// params:
//   turns   (flip/reverse, required >= 1) clean turns of the landing (escalating)
//   scale   (optional) multiplies the points added (Flow mode)
//   railId  (grind/cadence, required) stable rail id from features.ts
//   skyway  (optional) the trick landing enters the skyway: +SKYWAY_LINKS, uncapped
//   points / links (optional) override the table's base values (tuning hooks)
// Opens the chain if needed. Returns
//   { kind, trick, points, links, variety, repeat, factor, opened, multiplier }
// where points/links are what was added, trick=false marks a demoted repeat
// (grind on a known rail = support; cadence on a known rail = no-op), and
// multiplier is 0 when no chain is live. Returns null for a flip/reverse with
// turns < 1, and for a bonus kind (flipGrab) without a live chain. Throws on a rail kind without railId.
export function comboTrick(combo: Combo, kind: ComboKind, params?: TrickParams): TrickResult | null {
    const spec = TRICKS[kind];
    const railId = railOf(kind, spec, params);
    const turns = trickTurns(spec, params);
    if (turns === null) return null;
    const repeat = combo.kinds[kind];
    const support = repeatSupport(combo, kind, railId, repeat);
    if (support) return support;
    const kindFatigue = combo.fatigue[kind];
    const opened = !comboActive(combo);
    const factor = repeatFactor(spec, Math.floor(kindFatigue + 1e-9));
    const points = trickPoints(spec, turns, factor, params);
    const variety = repeat === 0;
    const links = trickLinks(spec, turns, variety, params);
    if (!addTrick(combo, spec, opened, links, points)) return null;
    combo.kinds[kind] = repeat + 1;
    if (variety) combo.variety++;
    combo.fatigue[kind] = kindFatigue + 1;
    if (!spec.bonus) recordFatigue(combo, kind);
    recordRail(combo, kind, railId);
    applyGrace(combo, spec);
    return trickResult(combo, { kind, trick: true, points, links, variety, repeat, factor, opened });
}
