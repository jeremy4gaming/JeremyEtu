// @ts-check
// Pure, deterministic combo chain and landing classification for Horizons.
// No DOM, audio or Three.js: the runtime owns feedback, this owns the numbers.

// Risk/reward comes from tricks. Only a trick (extendCombo = legacy clean flip,
// or comboTrick below) opens a chain and fully refreshes its grace. Relics and
// skyway entry are "support" actions
// (supportCombo): they never open a chain and add points at stake, but only the
// first COMBO_SUPPORT_LINKS support links after each trick also add a link and
// top the grace up by COMBO_SUPPORT_TOPUP. One flip followed by passive riding
// therefore banks within COMBO_GRACE + COMBO_SUPPORT_LINKS * COMBO_SUPPORT_TOPUP
// (2.8 s) of grounded time and peaks at 2 + 2 = 4 links (x2; 3 + 2 = 5 links,
// still x2, with comboTrick's variety link).
/**
 * @typedef {number | string} RailId
 * @typedef {Record<string, number>} KindCounts trick count (or fatigue) per trick kind
 * @typedef {{ points: number, links: number, perTurn: boolean, grace: 'full' | 'hold' | 'release', rail?: boolean, repeat?: readonly number[], bonus?: boolean }} TrickSpec
 * @typedef {{ id: string, bit: number, name: string, bonus: number, match: (tail: string[], combo: Combo) => boolean }} ChainName
 * @typedef {{
 *   links: number, pending: number, grace: number, tricks: number, support: number, relics: number,
 *   kinds: KindCounts, variety: number, hold: boolean, held: number,
 *   rail: RailId | null, railAccrued: number, rails: RailId[], cadences: RailId[],
 *   fatigue: KindCounts, style: number, named: number, sequence: string[]
 * }} Combo
 * @typedef {{ turns?: number, scale?: number, railId?: RailId | null, skyway?: boolean, points?: number, links?: number }} TrickParams
 * @typedef {{ kind: string, trick: boolean, points: number, links: number, variety: boolean, repeat: number, factor: number, opened: boolean, multiplier: number }} TrickResult
 * @typedef {{ points: number, multiplier: number, links: number }} ComboBank
 */

export const COMBO_GRACE = 2;             // seconds grounded without a new trick before banking
export const COMBO_MAX_MULTIPLIER = 5;
export const COMBO_LINKS_PER_STEP = 3;    // links needed per multiplier step
export const FLIP_POINTS = 250;           // base points per clean turn
export const FLIP_LINKS = 2;              // links per clean turn
export const PICKUP_LINKS = 1;
export const SKYWAY_LINKS = 1;
export const COMBO_SUPPORT_LINKS = 2;     // support links (relic/skyway) credited per trick
export const COMBO_SUPPORT_TOPUP = 0.4;   // seconds of grace per credited support link, capped at COMBO_GRACE
export const CLEAN_ALIGNMENT = 1.05;      // rad from upright
export const DIFFICULT_ALIGNMENT = 1.3;
export const WIPEOUT_ALIGNMENT = 2.2;
export const WIPEOUT_DURATION = 0.8;      // seconds of tumble / refused jump input
export const WIPEOUT_SPEED_FACTOR = 0.55;
export const SPEED_FLOOR = 7.2;           // matches nextTravelSpeed's floor

// H2-009 widened tricks (comboTrick). A trick is a clean flip, a grab, an
// air-entered grind or a grind cadence; passive riding still never opens a chain.
// - Variety: the first occurrence of each kind in a chain adds COMBO_VARIETY_LINKS.
// - Repeats of a kind in the same chain score down a ladder (Flow V3: x1, x0.85,
//   x0.7, x0.55, then x0.4 floor, indexed by the kind's fatigue, see below),
//   rounded to 5 points. Links are never decayed (the multiplier still rewards
//   activity; points reward variety).
// - Grace per kind: flip/grab/reverse refresh fully; grind refreshes fully and
//   holds the grace (rail hold: grounded time on a rail does not drain it);
//   cadence refreshes fully and releases the hold (the hop leaves the rail).
// - Rails: only the first grind on each rail id per chain is a trick; landing
//   again on the same rail is a support action (capped link, 0 points, still
//   holds). A cadence counts once per rail id per chain.
// - Rail accrual (railAccrue): 40 pts/s into the stake while held, 120 per rail.
// - R4 balance: grabs decay one step further (x0.1, 10 points) past the shared
//   ladder. A grab is the cheapest trick (1–2 per tap jump, no alignment risk);
//   at the x0.25 floor grab spam out-earned flip spam per second of play
//   (63 vs 46 base pts/s), now 21 vs 46, and mixed lines stay best (gameplay.md).
// The legacy functions (extendCombo, supportCombo, collectComboRelic, tickCombo,
// bankCombo, loseCombo, classifyLanding with two arguments) behave exactly as before.
export const COMBO_VARIETY_LINKS = 1;
// Flow V3: gentler shared ladder (was 1 / .75 / .5 / .25) so long varied chains
// stay worth riding; grabs keep their own steep ladder (cheapest trick).
export const COMBO_REPEAT_FACTORS = Object.freeze([1, 0.85, 0.7, 0.55, 0.4]); // last value is the floor
export const GRAB_REPEAT_FACTORS = Object.freeze([1, 0.75, 0.5, 0.25, 0.1]); // grab's own ladder (floor 10 pts)
export const COMBO_POINT_ROUNDING = 5;
export const COMBO_HOLD_LIMIT = 6;        // s: safety expiry of a rail hold (longest rail 36 u at 7.2 m/s ≈ 5 s)
export const RAIL_ACCRUAL_RATE = 40;      // points per second held on a rail, chain live
export const RAIL_ACCRUAL_CAP = 120;      // points per rail id
export const LATE_GRAB_TOLERANCE = 0.06;  // s of grab pose left at touchdown before it is "difficult"
export const COMBO_RAIL_MEMORY = 8;       // rail ids remembered per chain (you cannot ride back)

// --- Horizons 3.0 Flow V3 (GameplayAgent): extended trick grammar ----------
// - Rotations escalate: turn i (1-based) weighs 1 + ROTATION_ESCALATION·(i − 1),
//   so a flip is 250 / 650 / 1200 / 1900 for 1–4 turns (rotationWeight), and
//   every turn past the first adds ROTATION_BONUS_LINKS on top of its links
//   (flip links 2 / 5 / 8 / 11).
// - `reverse` is now wired: the back flip (« salto arrière ») of the one-button
//   grammar (a spin whose first press starts after the apex, Simulation.js).
// - `stretch` (« saisie tendue »): a grab tapped at the apex, longer pose.
// - `flipGrab` (« … saisi »): bonus when a flip and a grab share one air. Bonus
//   kinds never forgive fatigue and never emit their own `trick` event.
// - Fatigue instead of a raw count: a kind's ladder index is floor(fatigue);
//   each scored trick adds 1 to its own kind and forgives VARIETY_RECOVERY on
//   every other kind, so a chain cycling 3+ kinds decays slowly while spamming
//   one kind decays exactly as the old ladder (grab spam unchanged).
// - Style links (styleCombo): a perfect launch, a down-face landing boost and
//   hazards cleared (« au ras ! » when close) feed a live chain with a small,
//   separately capped allowance (COMBO_STYLE_LINKS per trick). They never open
//   a chain. One trick then passive riding + every support/style source banks
//   within COMBO_GRACE + (COMBO_SUPPORT_LINKS + COMBO_STYLE_LINKS)·TOPUP = 3.6 s.
// - params.scale multiplies the points added (Flow mode ×2 in Libre).
// - Named chains (chainCallout): « Enchaînement ×N » from COMBO_CHAIN_CALLOUT
//   tricks, plus named sequences (CHAIN_NAMES) once per chain with a bonus.
export const ROTATION_ESCALATION = 0.6;
export const ROTATION_BONUS_LINKS = 1;
export const VARIETY_RECOVERY = 0.45;       // 2 kinds alternating: +0.55 per cycle, 3 kinds: +0.1, 4+: none
export const COMBO_STYLE_LINKS = 2;
export const COMBO_CHAIN_CALLOUT = 4;       // tricks in a chain before « Enchaînement ×N »
export const COMBO_SEQUENCE_MEMORY = 6;     // base trick kinds remembered per chain

// grace: 'full' refresh | 'hold' (full + rail hold) | 'release' (full + end hold).
// perTurn: points/links scale with params.turns (>= 1 required), escalating.
// bonus: a reward riding on other tricks (no fatigue forgiveness, no event).
/** @type {Readonly<Record<string, Readonly<TrickSpec>>>} */
export const TRICKS = Object.freeze({
    flip: Object.freeze({ points: FLIP_POINTS, links: FLIP_LINKS, perTurn: true, grace: 'full' }),
    grab: Object.freeze({ points: 120, links: 1, perTurn: false, grace: 'full', repeat: GRAB_REPEAT_FACTORS }),
    grind: Object.freeze({ points: 100, links: 1, perTurn: false, grace: 'hold', rail: true }),
    cadence: Object.freeze({ points: 150, links: 1, perTurn: false, grace: 'release', rail: true }),
    // Flow V3: the back flip (spin started after the apex; front flips are `flip`).
    reverse: Object.freeze({ points: 275, links: 2, perTurn: true, grace: 'full' }),
    stretch: Object.freeze({ points: 180, links: 1, perTurn: false, grace: 'full', repeat: GRAB_REPEAT_FACTORS }),
    flipGrab: Object.freeze({ points: 200, links: 1, perTurn: false, grace: 'full', bonus: true })
});

// Style sources (styleCombo): points into the stake and one capped link.
/** @type {Readonly<Record<string, Readonly<{ points: number, links: number }>>>} */
export const STYLE = Object.freeze({
    perfect: Object.freeze({ points: 40, links: 1 }),
    boost: Object.freeze({ points: 30, links: 1 }),
    hazard: Object.freeze({ points: 60, links: 1 }),
    close: Object.freeze({ points: 120, links: 1 })
});

// Named sequences over the tail of the chain's base kinds (newest last), each
// once per chain. `bit` indexes combo.named. Checked by chainCallout.
/** @param {string} kind */
const ANY_FLIP = kind => kind === 'flip' || kind === 'reverse';
/** @type {readonly Readonly<ChainName>[]} */
export const CHAIN_NAMES = Object.freeze([
    Object.freeze({ id: 'allerRetour', bit: 1, name: 'Aller-retour', bonus: 150,
        /** @param {string[]} tail */
        match: tail => tail.length >= 2 && ANY_FLIP(tail[tail.length - 1])
            && tail.slice(-3, -1).some(kind => ANY_FLIP(kind) && kind !== tail[tail.length - 1]) }),
    Object.freeze({ id: 'chantDuCiel', bit: 2, name: 'Chant du ciel', bonus: 250,
        /** @param {string[]} tail */
        match: tail => tail.length >= 3 && tail[tail.length - 3] === 'grind' && tail[tail.length - 2] === 'cadence'
            && ANY_FLIP(tail[tail.length - 1]) }),
    Object.freeze({ id: 'palette', bit: 4, name: 'Palette complète', bonus: 300,
        /** @param {string[]} tail @param {Combo} combo */
        match: (tail, combo) => combo.variety >= 5 })
]);

/** @returns {KindCounts} */
function createKindCounts() {
    /** @type {KindCounts} */
    const counts = {};
    for (const kind in TRICKS) counts[kind] = 0;
    return counts;
}

// Cumulative escalation weight of `turns` rotations (1, 2.6, 4.8, 7.6, …).
/** @param {number} turns */
export function rotationWeight(turns) {
    const n = Math.max(0, Math.floor(turns));
    return n + ROTATION_ESCALATION * n * (n - 1) / 2;
}

/** @returns {Combo} */
export function createCombo() {
    // tricks: tricks in the chain; support: support links credited since
    // the last trick; relics: relics collected in the chain (SFX ladder index).
    // kinds: trick count per kind in the chain; variety: distinct kinds;
    // hold/held: rail hold flag and held grounded seconds; rail/railAccrued:
    // current rail id and its accrued points; rails/cadences: rail ids already
    // used for a grind / cadence trick in this chain.
    return {
        links: 0, pending: 0, grace: 0, tricks: 0, support: 0, relics: 0,
        kinds: createKindCounts(), variety: 0, hold: false, held: 0,
        rail: null, railAccrued: 0, rails: [], cadences: [],
        // Flow V3: fatigue per kind, style links since the last trick, named
        // sequences already called (bitmask) and the tail of base kinds.
        fatigue: createKindCounts(), style: 0, named: 0, sequence: []
    };
}

/** @param {Combo} combo */
export function comboActive(combo) {
    return combo.links > 0;
}

/** @param {Combo} combo */
export function comboMultiplier(combo) {
    if (combo.links <= 0) return 1;
    return Math.min(COMBO_MAX_MULTIPLIER, 1 + Math.floor(combo.links / COMBO_LINKS_PER_STEP));
}

/** @param {Combo} combo */
export function comboValue(combo) {
    return combo.pending * comboMultiplier(combo);
}

// A trick (clean flip): starts the chain if needed, fully refreshes the grace
// window and re-arms the support allowance.
/** @param {Combo} combo @param {number} links @param {number} [points] */
export function extendCombo(combo, links, points = 0) {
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
/** @param {Combo} combo @param {number} links @param {number} [points] */
export function supportCombo(combo, links, points = 0) {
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
/** @param {Combo} combo @param {number} points @returns {{ multiplier: number, chainIndex: number } | null} */
export function collectComboRelic(combo, points) {
    if (!comboActive(combo)) return null;
    const chainIndex = combo.relics++;
    return { multiplier: supportCombo(combo, PICKUP_LINKS, points), chainIndex };
}

/** @param {Combo} combo */
function clearCombo(combo) {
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
/** @param {Combo} combo @param {string} source @param {number} [scale] */
export function styleCombo(combo, source, scale = 1) {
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
/**
 * @param {Combo} combo
 * @param {number} [scale]
 * @returns {{ name: string, count: number, special: ChainName | null, bonus: number, links: number } | null}
 */
export function chainCallout(combo, scale = 1) {
    if (!comboActive(combo)) return null;
    const tail = combo.sequence ?? [];
    /** @type {ChainName | null} */
    let special = null;
    for (const entry of CHAIN_NAMES) {
        if ((combo.named & entry.bit) || !entry.match(tail, combo)) continue;
        special = entry;
        combo.named |= entry.bit;
        break;
    }
    let bonus = 0, links = 0;
    if (special) {
        bonus = Math.round(special.bonus * scale);
        links = 1;
        combo.pending += bonus;
        combo.links += links;
    }
    if (!special && combo.tricks < COMBO_CHAIN_CALLOUT) return null;
    return { name: special ? special.name : 'Enchaînement', count: combo.tricks, special, bonus, links };
}

const SALTO = Object.freeze(['', 'Salto', 'Double salto', 'Triple salto', 'Quadruple salto']);

// French display name of a trick (sentence case; the runtime upper-cases).
// turns: rotations (flip / reverse); grabbed: the same air held a grab
// (« … saisi »); quiet: Voyage / Zen (never a digit).
/** @param {string} kind @param {number} [turns] @param {boolean} [grabbed] @param {boolean} [quiet] */
export function trickName(kind, turns = 1, grabbed = false, quiet = false) {
    switch (kind) {
        case 'flip':
        case 'reverse': {
            const n = Math.max(1, Math.floor(turns));
            let name = n < SALTO.length ? SALTO[n] : quiet ? 'Saltos en cascade' : `Salto ×${n}`;
            if (kind === 'reverse') name += n < SALTO.length ? ' arrière' : ' (arrière)';
            return grabbed ? `${name} saisi` : name;
        }
        case 'grab': return 'Saisie';
        case 'stretch': return 'Saisie tendue';
        case 'grind': return 'Chant de pierre';
        case 'cadence': return 'Cadence';
        case 'flipGrab': return 'Salto saisi';
        default: return '';
    }
}

// A kind may carry its own ladder (spec.repeat); the last value is its floor.
/** @param {Readonly<TrickSpec>} spec @param {number} repeat */
function repeatFactor(spec, repeat) {
    const ladder = spec.repeat ?? COMBO_REPEAT_FACTORS;
    return ladder[Math.min(repeat, ladder.length - 1)];
}

/** @param {number} base @param {number} factor */
function decayPoints(base, factor) {
    if (factor === 1) return base;
    return Math.round(base * factor / COMBO_POINT_ROUNDING) * COMBO_POINT_ROUNDING;
}

/** @param {RailId[]} list @param {RailId} id */
function remember(list, id) {
    list.push(id);
    if (list.length > COMBO_RAIL_MEMORY) list.shift();
}

/**
 * @param {string} kind @param {boolean} trick @param {number} points @param {number} links @param {boolean} variety
 * @param {number} repeat @param {number} factor @param {boolean} opened @param {Combo} combo
 * @returns {TrickResult}
 */
function trickResult(kind, trick, points, links, variety, repeat, factor, opened, combo) {
    return { kind, trick, points, links, variety, repeat, factor, opened,
        multiplier: comboActive(combo) ? comboMultiplier(combo) : 0 };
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
/** @param {Combo} combo @param {string} kind @param {TrickParams} [params] @returns {TrickResult | null} */
export function comboTrick(combo, kind, params) {
    const spec = TRICKS[kind];
    if (!spec) throw new RangeError(`comboTrick: unknown trick kind "${kind}"`);
    const railParam = params?.railId;
    if (spec.rail && (railParam === undefined || railParam === null)) {
        throw new TypeError(`comboTrick: "${kind}" requires params.railId`);
    }
    // Defined for every rail kind (grind / cadence): the throw above covers it.
    const railId = /** @type {RailId} */ (railParam);
    let turns = 1;
    if (spec.perTurn) {
        turns = Math.floor(params?.turns ?? 0);
        if (!(turns >= 1)) return null;
    }
    const repeat = combo.kinds[kind];
    const fatigue = combo.fatigue ??= createKindCounts();
    if (kind === 'grind' && comboActive(combo) && combo.rails.includes(railId)) {
        // Landing again on the same rail: support only, but still on the rail.
        const before = combo.links;
        supportCombo(combo, 1);
        pauseGrace(combo);
        return trickResult(kind, false, 0, combo.links - before, false, repeat, 0, false, combo);
    }
    if (kind === 'cadence' && comboActive(combo) && combo.cadences.includes(railId)) {
        resumeGrace(combo);
        return trickResult(kind, false, 0, 0, false, repeat, 0, false, combo);
    }
    const opened = !comboActive(combo);
    const factor = repeatFactor(spec, Math.floor(fatigue[kind] + 1e-9));
    // Flow V3: escalating rotations; params.scale (Flow mode) after the decay.
    const weight = spec.perTurn ? rotationWeight(turns) : 1;
    const points = Math.round(decayPoints((params?.points ?? spec.points) * weight, factor) * (params?.scale ?? 1));
    const variety = repeat === 0;
    const links = (params?.links ?? spec.links) * turns + (spec.perTurn ? ROTATION_BONUS_LINKS * (turns - 1) : 0)
        + (variety ? COMBO_VARIETY_LINKS : 0) + (params?.skyway ? SKYWAY_LINKS : 0);
    if (spec.bonus) {
        // A bonus rides on the tricks it rewards: it never opens a chain nor
        // counts as a trick (combo.tricks, support / style allowances unchanged).
        if (opened) return null;
        combo.links += links;
        combo.pending += points;
        combo.grace = COMBO_GRACE;
    } else {
        extendCombo(combo, links, points);
    }
    combo.kinds[kind] = repeat + 1;
    if (variety) combo.variety++;
    fatigue[kind] += 1;
    if (!spec.bonus) {
        for (const other in fatigue) if (other !== kind) fatigue[other] = Math.max(0, fatigue[other] - VARIETY_RECOVERY);
        const sequence = combo.sequence ??= [];
        sequence.push(kind);
        if (sequence.length > COMBO_SEQUENCE_MEMORY) sequence.shift();
    }
    if (kind === 'grind') {
        remember(combo.rails, railId);
        combo.rail = railId;
        combo.railAccrued = 0;
    } else if (kind === 'cadence') {
        remember(combo.cadences, railId);
    }
    if (spec.grace === 'hold') pauseGrace(combo);
    else if (spec.grace === 'release') resumeGrace(combo);
    return trickResult(kind, true, points, links, variety, repeat, factor, opened, combo);
}

// Rail hold: while held, grounded time does not drain the grace (the rail is
// treated like the air). comboTrick('grind') pauses, comboTrick('cadence')
// resumes; the runtime must also resume on a non-cadence hop and at the rail-end
// exit. Only a live chain can be held (invariant: hold => active), so a stale
// hold can never leak into a later chain. Safety: a hold expires after
// COMBO_HOLD_LIMIT held grounded seconds.
/** @param {Combo} combo */
export function pauseGrace(combo) {
    if (!comboActive(combo)) return;
    if (!combo.hold) combo.held = 0;
    combo.hold = true;
}

/** @param {Combo} combo */
export function resumeGrace(combo) {
    combo.hold = false;
    combo.held = 0;
}

/** @param {Combo} combo */
export function comboHeld(combo) {
    return combo.hold === true && comboActive(combo);
}

// Per fixed step while on a rail: accrues RAIL_ACCRUAL_RATE pts/s into the
// stake, at most RAIL_ACCRUAL_CAP per rail id. Only while a chain is live and
// held. Returns the integer points added this step (usually 0 or 1). No allocation.
/** @param {Combo} combo @param {number} delta */
export function railAccrue(combo, delta) {
    if (!comboActive(combo) || !combo.hold || combo.rail === null) return 0;
    // The epsilon absorbs fixed-step float drift (360 × 40/120 = 119.999…).
    const before = Math.floor(combo.railAccrued + 1e-6);
    combo.railAccrued = Math.min(RAIL_ACCRUAL_CAP, combo.railAccrued + RAIL_ACCRUAL_RATE * Math.max(0, delta));
    const added = Math.floor(combo.railAccrued + 1e-6) - before;
    combo.pending += added;
    return added;
}

// Commits the chain; returns what was earned (points already multiplied).
/** @param {Combo} combo @returns {ComboBank} */
export function bankCombo(combo) {
    const result = { points: comboValue(combo), multiplier: comboMultiplier(combo), links: combo.links };
    clearCombo(combo);
    return result;
}

// Drops the chain; returns what was at stake.
/** @param {Combo} combo @returns {ComboBank} */
export function loseCombo(combo) {
    const result = { points: comboValue(combo), multiplier: comboMultiplier(combo), links: combo.links };
    clearCombo(combo);
    return result;
}

// Advances the grace window. Only grounded time counts; the air is safe, and so
// is a rail hold (pauseGrace) until it is resumed or reaches COMBO_HOLD_LIMIT.
// Returns the banked result when the window closes, otherwise null.
/** @param {Combo} combo @param {number} delta @param {boolean} grounded @returns {ComboBank | null} */
export function tickCombo(combo, delta, grounded) {
    if (!comboActive(combo) || !grounded) return null;
    if (combo.hold) {
        combo.held += delta;
        if (combo.held < COMBO_HOLD_LIMIT) return null;
        resumeGrace(combo);
    }
    combo.grace = Math.max(0, combo.grace - delta);
    return combo.grace > 0 ? null : bankCombo(combo);
}

// alignment: absolute angle from upright in [0, π].
// Widened (H2-009, optional): grabs = grabs completed in the jump (a grab-only
// jump can land clean); grabRemaining = seconds of grab pose left at touchdown.
// A late grab (> LATE_GRAB_TOLERANCE) is 'difficult', never a wipeout by
// itself (over-rotation beyond WIPEOUT_ALIGNMENT still is). Two-argument calls
// are unchanged.
/** @param {number} turns @param {number} alignment @param {number} [grabs] @param {number} [grabRemaining] @returns {'clean' | 'difficult' | 'wipeout' | 'ordinary'} */
export function classifyLanding(turns, alignment, grabs = 0, grabRemaining = 0) {
    if (grabRemaining > LATE_GRAB_TOLERANCE && alignment <= WIPEOUT_ALIGNMENT) return 'difficult';
    if (turns + grabs > 0 && alignment < CLEAN_ALIGNMENT) return 'clean';
    if (alignment > WIPEOUT_ALIGNMENT) return 'wipeout';
    if (alignment > DIFFICULT_ALIGNMENT) return 'difficult';
    return 'ordinary';
}

/** @param {number} speed */
export function wipeoutSpeed(speed) {
    return Math.max(SPEED_FLOOR, speed * WIPEOUT_SPEED_FACTOR);
}

// Forward (negative) roll from a normalized angle in (-π, π] to the next upright pose.
/** @param {number} angle */
export function tumbleSpan(angle) {
    return angle < 0 ? angle + Math.PI * 2 : angle;
}
