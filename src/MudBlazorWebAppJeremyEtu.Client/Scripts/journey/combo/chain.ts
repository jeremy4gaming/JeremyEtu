// État de la chaîne : enjeu, fenêtre de grâce, maintien sur rail, style et enchaînements nommés.
// Ni DOM, ni audio, ni Three.js. Le calcul des figures est dans tricks.ts.
import type { ChainName, Combo, ComboBank, KindCounts } from './types.ts';
import {
    CHAIN_NAMES,
    COMBO_CHAIN_CALLOUT,
    COMBO_GRACE,
    COMBO_HOLD_LIMIT,
    COMBO_LINKS_PER_STEP,
    COMBO_MAX_MULTIPLIER,
    COMBO_STYLE_LINKS,
    COMBO_SUPPORT_LINKS,
    COMBO_SUPPORT_TOPUP,
    PICKUP_LINKS,
    RAIL_ACCRUAL_CAP,
    RAIL_ACCRUAL_RATE,
    ROTATION_ESCALATION,
    STYLE,
    TRICKS,
} from './tuning.ts';

// Cumulative escalation weight of `turns` rotations (1, 2.6, 4.8, 7.6, …).
export function rotationWeight(turns: number) {
    const n = Math.max(0, Math.floor(turns));
    return n + (ROTATION_ESCALATION * n * (n - 1)) / 2;
}

export function createKindCounts(): KindCounts {
    const counts: KindCounts = {};
    for (const kind in TRICKS) counts[kind] = 0;
    return counts;
}

export function createCombo(): Combo {
    // tricks: tricks in the chain; support: support links credited since
    // the last trick; relics: relics collected in the chain (SFX ladder index).
    // kinds: trick count per kind in the chain; variety: distinct kinds;
    // hold/held: rail hold flag and held grounded seconds; rail/railAccrued:
    // current rail id and its accrued points; rails/cadences: rail ids already
    // used for a grind / cadence trick in this chain.
    return {
        links: 0,
        pending: 0,
        grace: 0,
        tricks: 0,
        support: 0,
        relics: 0,
        kinds: createKindCounts(),
        variety: 0,
        hold: false,
        held: 0,
        rail: null,
        railAccrued: 0,
        rails: [],
        cadences: [],
        // Flow V3: fatigue per kind, style links since the last trick, named
        // sequences already called (bitmask) and the tail of base kinds.
        fatigue: createKindCounts(),
        style: 0,
        named: 0,
        sequence: [],
    };
}

export function comboActive(combo: Combo) {
    return combo.links > 0;
}

export function comboMultiplier(combo: Combo) {
    if (combo.links <= 0) return 1;
    return Math.min(COMBO_MAX_MULTIPLIER, 1 + Math.floor(combo.links / COMBO_LINKS_PER_STEP));
}

export function comboValue(combo: Combo) {
    return combo.pending * comboMultiplier(combo);
}

// A trick (clean flip): starts the chain if needed, fully refreshes the grace
// window and re-arms the support allowance.
export function extendCombo(combo: Combo, links: number, points = 0) {
    combo.links += links;
    combo.pending += points;
    combo.grace = COMBO_GRACE;
    combo.tricks++;
    combo.support = 0;
    combo.style = 0;
    return comboMultiplier(combo);
}

// A support action (relic, skyway entry). Never opens a chain: returns 0 when
// none is live (the caller scores the action directly). Otherwise its points
// join the stake; up to COMBO_SUPPORT_LINKS links per trick are credited and
// each credited link tops the grace up by COMBO_SUPPORT_TOPUP (<= COMBO_GRACE).
export function supportCombo(combo: Combo, links: number, points = 0) {
    if (!comboActive(combo)) return 0;
    combo.pending += points;
    const credited = Math.max(0, Math.min(links, COMBO_SUPPORT_LINKS - combo.support));
    if (credited > 0) {
        combo.links += credited;
        combo.support += credited;
        combo.grace = Math.min(COMBO_GRACE, combo.grace + credited * COMBO_SUPPORT_TOPUP);
    }
    return comboMultiplier(combo);
}

// A relic during a live chain: support action plus its 0-based index in the
// chain (drives the pickup SFX ladder). Returns null when no chain is live.
export function collectComboRelic(combo: Combo, points: number): { multiplier: number; chainIndex: number } | null {
    if (!comboActive(combo)) return null;
    const chainIndex = combo.relics++;
    return { multiplier: supportCombo(combo, PICKUP_LINKS, points), chainIndex };
}

function clearCombo(combo: Combo) {
    combo.links = 0;
    combo.pending = 0;
    combo.grace = 0;
    combo.tricks = 0;
    combo.support = 0;
    combo.relics = 0;
    // Widened-trick state (tolerates combos created before H2-009).
    if (combo.kinds) for (const kind in combo.kinds) combo.kinds[kind] = 0;
    combo.variety = 0;
    combo.hold = false;
    combo.held = 0;
    combo.rail = null;
    combo.railAccrued = 0;
    if (combo.rails) combo.rails.length = 0;
    if (combo.cadences) combo.cadences.length = 0;
    // Flow V3 state (tolerates combos created before V3).
    if (combo.fatigue) for (const kind in combo.fatigue) combo.fatigue[kind] = 0;
    combo.style = 0;
    combo.named = 0;
    if (combo.sequence) combo.sequence.length = 0;
}

// Flow V3 style link (perfect launch, landing boost, hazard / close call).
// Never opens a chain: returns 0 when none is live. Otherwise adds the source's
// points (× scale) to the stake and, within COMBO_STYLE_LINKS per trick, one
// link and a COMBO_SUPPORT_TOPUP grace top-up (<= COMBO_GRACE).
export function styleCombo(combo: Combo, source: string, scale = 1) {
    const spec = STYLE[source];
    if (!spec) throw new RangeError(`styleCombo: unknown style source "${source}"`);
    if (!comboActive(combo)) return 0;
    combo.pending += Math.round(spec.points * scale);
    combo.style ??= 0;
    const credited = Math.max(0, Math.min(spec.links, COMBO_STYLE_LINKS - combo.style));
    if (credited > 0) {
        combo.links += credited;
        combo.style += credited;
        combo.grace = Math.min(COMBO_GRACE, combo.grace + credited * COMBO_SUPPORT_TOPUP);
    }
    return comboMultiplier(combo);
}

// Named callout after a landing's (or hop's) tricks. Returns null, or
// { name, count, special, bonus, links } where `special` is a CHAIN_NAMES entry
// newly matched (its bonus × scale and one link are added to the stake) and
// count the tricks in the chain (« Enchaînement ×count » from COMBO_CHAIN_CALLOUT).
export function chainCallout(
    combo: Combo,
    scale = 1
): { name: string; count: number; special: ChainName | null; bonus: number; links: number } | null {
    if (!comboActive(combo)) return null;
    const tail = combo.sequence ?? [];
    let special: ChainName | null = null;
    for (const entry of CHAIN_NAMES) {
        if (combo.named & entry.bit || !entry.match(tail, combo)) continue;
        special = entry;
        combo.named |= entry.bit;
        break;
    }
    let bonus = 0,
        links = 0;
    if (special) {
        bonus = Math.round(special.bonus * scale);
        links = 1;
        combo.pending += bonus;
        combo.links += links;
    }
    if (!special && combo.tricks < COMBO_CHAIN_CALLOUT) return null;
    return { name: special ? special.name : 'Enchaînement', count: combo.tricks, special, bonus, links };
}

// Rail hold: while held, grounded time does not drain the grace (the rail is
// treated like the air). comboTrick('grind') pauses, comboTrick('cadence')
// resumes; the runtime must also resume on a non-cadence hop and at the rail-end
// exit. Only a live chain can be held (invariant: hold => active), so a stale
// hold can never leak into a later chain. Safety: a hold expires after
// COMBO_HOLD_LIMIT held grounded seconds.
export function pauseGrace(combo: Combo) {
    if (!comboActive(combo)) return;
    if (!combo.hold) combo.held = 0;
    combo.hold = true;
}

export function resumeGrace(combo: Combo) {
    combo.hold = false;
    combo.held = 0;
}

// Per fixed step while on a rail: accrues RAIL_ACCRUAL_RATE pts/s into the
// stake, at most RAIL_ACCRUAL_CAP per rail id. Only while a chain is live and
// held. Returns the integer points added this step (usually 0 or 1). No allocation.
export function railAccrue(combo: Combo, delta: number) {
    if (!comboActive(combo) || !combo.hold || combo.rail === null) return 0;
    // The epsilon absorbs fixed-step float drift (360 × 40/120 = 119.999…).
    const before = Math.floor(combo.railAccrued + 1e-6);
    combo.railAccrued = Math.min(RAIL_ACCRUAL_CAP, combo.railAccrued + RAIL_ACCRUAL_RATE * Math.max(0, delta));
    const added = Math.floor(combo.railAccrued + 1e-6) - before;
    combo.pending += added;
    return added;
}

// Commits the chain; returns what was earned (points already multiplied).
export function bankCombo(combo: Combo): ComboBank {
    const result = { points: comboValue(combo), multiplier: comboMultiplier(combo), links: combo.links };
    clearCombo(combo);
    return result;
}

// Drops the chain; returns what was at stake.
export function loseCombo(combo: Combo): ComboBank {
    const result = { points: comboValue(combo), multiplier: comboMultiplier(combo), links: combo.links };
    clearCombo(combo);
    return result;
}

// Advances the grace window. Only grounded time counts; the air is safe, and so
// is a rail hold (pauseGrace) until it is resumed or reaches COMBO_HOLD_LIMIT.
// Returns the banked result when the window closes, otherwise null.
export function tickCombo(combo: Combo, delta: number, grounded: boolean): ComboBank | null {
    if (!comboActive(combo) || !grounded) return null;
    if (combo.hold) {
        combo.held += delta;
        if (combo.held < COMBO_HOLD_LIMIT) return null;
        resumeGrace(combo);
    }
    combo.grace = Math.max(0, combo.grace - delta);
    return combo.grace > 0 ? null : bankCombo(combo);
}
