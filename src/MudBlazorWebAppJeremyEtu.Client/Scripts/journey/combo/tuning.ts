// Tables de réglage de la chaîne de combo : grâce, liens, points, sources de figures et de style.
import type { ChainName, Combo, TrickSpec } from './types.ts';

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
export const LATE_GRAB_TOLERANCE = 0.06; // s of grab pose left at touchdown before it is "difficult"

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
export const VARIETY_RECOVERY = 0.45; // 2 kinds alternating: +0.55 per cycle, 3 kinds: +0.1, 4+: none
export const COMBO_STYLE_LINKS = 2;
export const COMBO_CHAIN_CALLOUT = 4; // tricks in a chain before « Enchaînement ×N »
export const COMBO_SEQUENCE_MEMORY = 6; // base trick kinds remembered per chain

// grace: 'full' refresh | 'hold' (full + rail hold) | 'release' (full + end hold).
// perTurn: points/links scale with params.turns (>= 1 required), escalating.
// bonus: a reward riding on other tricks (no fatigue forgiveness, no event).
export const TRICKS: Readonly<Record<string, Readonly<TrickSpec>>> = Object.freeze({
    flip: Object.freeze({ points: FLIP_POINTS, links: FLIP_LINKS, perTurn: true, grace: 'full' }),
    grab: Object.freeze({ points: 120, links: 1, perTurn: false, grace: 'full', repeat: GRAB_REPEAT_FACTORS }),
    grind: Object.freeze({ points: 100, links: 1, perTurn: false, grace: 'hold', rail: true }),
    cadence: Object.freeze({ points: 150, links: 1, perTurn: false, grace: 'release', rail: true }),
    // Flow V3: the back flip (spin started after the apex; front flips are `flip`).
    reverse: Object.freeze({ points: 275, links: 2, perTurn: true, grace: 'full' }),
    stretch: Object.freeze({ points: 180, links: 1, perTurn: false, grace: 'full', repeat: GRAB_REPEAT_FACTORS }),
    flipGrab: Object.freeze({ points: 200, links: 1, perTurn: false, grace: 'full', bonus: true }),
});

// Style sources (styleCombo): points into the stake and one capped link.
export const STYLE: Readonly<Record<string, Readonly<{ points: number; links: number }>>> = Object.freeze({
    perfect: Object.freeze({ points: 40, links: 1 }),
    boost: Object.freeze({ points: 30, links: 1 }),
    hazard: Object.freeze({ points: 60, links: 1 }),
    close: Object.freeze({ points: 120, links: 1 }),
});

// Named sequences over the tail of the chain's base kinds (newest last), each
// once per chain. `bit` indexes combo.named. Checked by chainCallout.
const ANY_FLIP = (kind: string | undefined) => kind === 'flip' || kind === 'reverse';
export const CHAIN_NAMES: readonly Readonly<ChainName>[] = Object.freeze([
    Object.freeze({
        id: 'allerRetour',
        bit: 1,
        name: 'Aller-retour',
        bonus: 150,
        match: (tail: string[]) =>
            tail.length >= 2 &&
            ANY_FLIP(tail[tail.length - 1]) &&
            tail.slice(-3, -1).some((kind) => ANY_FLIP(kind) && kind !== tail[tail.length - 1]),
    }),
    Object.freeze({
        id: 'chantDuCiel',
        bit: 2,
        name: 'Chant du ciel',
        bonus: 250,
        match: (tail: string[]) =>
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
        match: (_tail: string[], combo: Combo) => combo.variety >= 5,
    }),
]);
