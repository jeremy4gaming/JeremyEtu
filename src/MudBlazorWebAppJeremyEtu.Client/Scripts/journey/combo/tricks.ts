// Figures élargies (H2-009, Flow V3) : points, fatigue, rails et grâce par type.
import type { Combo, KindCounts, RailId, TrickParams, TrickResult, TrickSpec } from './types.ts';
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
    createKindCounts,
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

// Tours propres d'une figure rotative (au moins 1, sinon null) ; les autres valent un tour.
function trickTurns(spec: Readonly<TrickSpec>, params?: TrickParams): number | null {
    if (!spec.perTurn) return 1;
    const turns = Math.floor(params?.turns ?? 0);
    return turns >= 1 ? turns : null;
}

// Les figures sur rail (grind / cadence) exigent un identifiant de rail ; le transtypage couvre les autres.
function railOf(kind: string, spec: Readonly<TrickSpec>, params?: TrickParams): RailId {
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

// Répétition sur un rail connu : action de soutien (grind) ou sans effet (cadence).
function repeatSupport(combo: Combo, kind: string, railId: RailId, repeat: number): TrickResult | null {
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

// Un bonus accompagne les figures qu'il récompense : il n'ouvre jamais de chaîne et ne compte pas
// comme figure (combo.tricks, soutien et style inchangés). False : pas de chaîne.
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

// Fatigue : une figure comptée ajoute 1 à son type et fait retomber les autres.
function recordFatigue(combo: Combo, kind: string, fatigue: KindCounts) {
    for (const [other, count] of Object.entries(fatigue)) {
        if (other !== kind) fatigue[other] = Math.max(0, count - VARIETY_RECOVERY);
    }
    const sequence = (combo.sequence ??= []);
    sequence.push(kind);
    if (sequence.length > COMBO_SEQUENCE_MEMORY) sequence.shift();
}

function recordRail(combo: Combo, kind: string, railId: RailId) {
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

// Widened trick (H2-009, Flow V3). kind: 'flip' | 'grab' | 'grind' | 'cadence'
// | 'reverse' | 'stretch' | 'flipGrab'.
// params:
//   turns   (flip/reverse, required >= 1) clean turns of the landing (escalating)
//   scale   (optional) multiplies the points added (Flow mode)
//   railId  (grind/cadence, required) stable rail id from Features.js
//   skyway  (optional) the trick landing enters the skyway: +SKYWAY_LINKS, uncapped
//   points / links (optional) override the table's base values (tuning hooks)
// Opens the chain if needed. Returns
//   { kind, trick, points, links, variety, repeat, factor, opened, multiplier }
// where points/links are what was added, trick=false marks a demoted repeat
// (grind on a known rail = support; cadence on a known rail = no-op), and
// multiplier is 0 when no chain is live. Returns null for a flip/reverse with
// turns < 1, and for a bonus kind (flipGrab) without a live chain. Throws on an unknown kind or a rail kind without railId.
export function comboTrick(combo: Combo, kind: string, params?: TrickParams): TrickResult | null {
    const spec = TRICKS[kind];
    if (!spec) throw new RangeError(`comboTrick: unknown trick kind "${kind}"`);
    const railId = railOf(kind, spec, params);
    const turns = trickTurns(spec, params);
    if (turns === null) return null;
    const repeat = required(combo.kinds[kind], 'combo.kinds[kind]');
    const fatigue = (combo.fatigue ??= createKindCounts());
    const support = repeatSupport(combo, kind, railId, repeat);
    if (support) return support;
    const kindFatigue = required(fatigue[kind], 'fatigue[kind]');
    const opened = !comboActive(combo);
    const factor = repeatFactor(spec, Math.floor(kindFatigue + 1e-9));
    const points = trickPoints(spec, turns, factor, params);
    const variety = repeat === 0;
    const links = trickLinks(spec, turns, variety, params);
    if (!addTrick(combo, spec, opened, links, points)) return null;
    combo.kinds[kind] = repeat + 1;
    if (variety) combo.variety++;
    fatigue[kind] = kindFatigue + 1;
    if (!spec.bonus) recordFatigue(combo, kind, fatigue);
    recordRail(combo, kind, railId);
    applyGrace(combo, spec);
    return trickResult(combo, { kind, trick: true, points, links, variety, repeat, factor, opened });
}
