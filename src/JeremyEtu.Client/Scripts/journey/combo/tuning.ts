// Tuning tables of the combo chain: grace, links, points, sources of tricks and style.
import type { ChainName, Combo, ComboKind, StyleSource, TrickSpec } from './types.ts';

export const COMBO_GRACE = 2; // seconds grounded without a new trick before banking
export const COMBO_MAX_MULTIPLIER = 5;
export const COMBO_LINKS_PER_STEP = 3; // links needed per multiplier step
export const FLIP_POINTS = 250; // base points per clean turn
export const FLIP_LINKS = 2; // links per clean turn
export const PICKUP_LINKS = 1;
export const SKYWAY_LINKS = 1;
export const COMBO_SUPPORT_LINKS = 2; // support links (relic/skyway) credited per trick
export const COMBO_SUPPORT_TOPUP = 0.4; // seconds of grace per credited support link, capped at COMBO_GRACE
export const COMBO_HOLD_LIMIT = 6; // s: safety expiry of a rail hold (longest rail 36 u at 7.2 m/s ≈ 5 s)
export const COMBO_RAIL_MEMORY = 8; // rail ids remembered per chain (you cannot ride back)
export const RAIL_ACCRUAL_RATE = 40; // points per second held on a rail, chain live
export const RAIL_ACCRUAL_CAP = 120; // points per rail id
export const COMBO_POINT_ROUNDING = 5;

// The tricks (comboTrick): a clean turn, a grab, a rail taken from the air, a cadence.
// - The first of each kind in a chain adds COMBO_VARIETY_LINKS.
// - A kind that comes back scores less and less (COMBO_REPEAT_FACTORS, the last one being the floor), but its links stay
//   whole: the multiplier rewards activity, the points reward variety. A kind tires by 1 each time that it scores, and
//   rests by VARIETY_RECOVERY at each trick of another kind.
// - The grab is the cheapest trick, one or two per tap jump and no risk at the landing. Its own ladder goes lower, or
//   tapping would pay more per second than turning.
// - A rail counts once per chain, and so does its cadence. Riding it holds the grace, and earns RAIL_ACCRUAL_RATE points
//   per second up to RAIL_ACCRUAL_CAP. Landing on it again is support.
// - Turns escalate: turn i weighs 1 + ROTATION_ESCALATION × (i − 1), and brings ROTATION_BONUS_LINKS more from the second.
// - `reverse` is the back flip, `stretch` a grab at the apex. `flipGrab`, a turn and a grab in the same air, is a bonus: it
//   rests no other kind and sends no event.
// - Style (styleCombo: perfect launch, landing on a down-face, hazard cleared) feeds a living chain, up to
//   COMBO_STYLE_LINKS per trick. It never opens one.
// - « Enchaînement ×N » is told from COMBO_CHAIN_CALLOUT tricks, a named sequence (CHAIN_NAMES) once per chain.
export const COMBO_VARIETY_LINKS = 1;
export const COMBO_REPEAT_FACTORS = Object.freeze([1, 0.85, 0.7, 0.55, 0.4]);
export const GRAB_REPEAT_FACTORS = Object.freeze([1, 0.75, 0.5, 0.25, 0.1]);
export const LATE_GRAB_TOLERANCE = 0.06; // s of grab pose left at touchdown before it is "difficult"
export const ROTATION_ESCALATION = 0.6;
export const ROTATION_BONUS_LINKS = 1;
export const VARIETY_RECOVERY = 0.45; // 2 kinds alternating: +0.55 per cycle, 3 kinds: +0.1, 4+: none
export const COMBO_STYLE_LINKS = 2;
export const COMBO_CHAIN_CALLOUT = 4; // tricks in a chain before « Enchaînement ×N »
export const COMBO_SEQUENCE_MEMORY = 6; // base trick kinds remembered per chain

// grace: 'full' refresh | 'hold' (full + rail hold) | 'release' (full + end hold).
// perTurn: points/links scale with params.turns (>= 1 required), escalating.
// bonus: a reward riding on other tricks (no fatigue forgiveness, no event).
export const TRICKS: Readonly<Record<ComboKind, Readonly<TrickSpec>>> = Object.freeze({
    flip: Object.freeze({ points: FLIP_POINTS, links: FLIP_LINKS, perTurn: true, grace: 'full' }),
    grab: Object.freeze({ points: 120, links: 1, perTurn: false, grace: 'full', repeat: GRAB_REPEAT_FACTORS }),
    grind: Object.freeze({ points: 100, links: 1, perTurn: false, grace: 'hold', rail: true }),
    cadence: Object.freeze({ points: 150, links: 1, perTurn: false, grace: 'release', rail: true }),
    // The back flip (spin started after the apex; front flips are `flip`).
    reverse: Object.freeze({ points: 275, links: 2, perTurn: true, grace: 'full' }),
    stretch: Object.freeze({ points: 180, links: 1, perTurn: false, grace: 'full', repeat: GRAB_REPEAT_FACTORS }),
    flipGrab: Object.freeze({ points: 200, links: 1, perTurn: false, grace: 'full', bonus: true }),
});

// Style sources (styleCombo): points into the stake and one capped link.
export const STYLE: Readonly<Record<StyleSource, Readonly<{ points: number; links: number }>>> = Object.freeze({
    perfect: Object.freeze({ points: 40, links: 1 }),
    boost: Object.freeze({ points: 30, links: 1 }),
    hazard: Object.freeze({ points: 60, links: 1 }),
    close: Object.freeze({ points: 120, links: 1 }),
});

// Named sequences over the tail of the chain's base kinds (newest last), each
// once per chain. `bit` indexes combo.named. Checked by chainCallout.
const ANY_FLIP = (kind: ComboKind | undefined) => kind === 'flip' || kind === 'reverse';
export const CHAIN_NAMES: readonly Readonly<ChainName>[] = Object.freeze([
    Object.freeze({
        id: 'allerRetour',
        bit: 1,
        name: 'Aller-retour',
        bonus: 150,
        match: (tail: ComboKind[]) =>
            tail.length >= 2 &&
            ANY_FLIP(tail[tail.length - 1]) &&
            tail.slice(-3, -1).some((kind) => ANY_FLIP(kind) && kind !== tail[tail.length - 1]),
    }),
    Object.freeze({
        id: 'chantDuCiel',
        bit: 2,
        name: 'Chant du ciel',
        bonus: 250,
        match: (tail: ComboKind[]) =>
            tail.length >= 3 &&
            tail[tail.length - 3] === 'grind' &&
            tail[tail.length - 2] === 'cadence' &&
            ANY_FLIP(tail[tail.length - 1]),
    }),
    Object.freeze({
        id: 'palette',
        bit: 4,
        name: 'Palette complète',
        bonus: 300,
        match: (_tail: ComboKind[], combo: Combo) => combo.variety >= 5,
    }),
]);
