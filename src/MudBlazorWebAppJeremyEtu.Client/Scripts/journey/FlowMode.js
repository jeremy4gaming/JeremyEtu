// @ts-check
// Horizons 3.0 Flow V3 (GameplayAgent) — the Flow gauge and Flow mode. Pure and
// deterministic: no DOM, audio or Three.js, no allocation per tick. The runtime
// (runtime/Simulation.js "Flow V3" blocks) feeds gains / breaks, ticks it once
// per fixed step and applies the effects (cap bonus, acceleration, score, magnet).
//
// Rules (vision.md « Horizons 3.0 », chantier 3):
// - The gauge (0..1) fills from landed tricks, perfect launches, clean and
//   down-face landings and hazards cleared (FLOW_GAIN). It decays by
//   FLOW_MODE.decay per second once FLOW_MODE.decayDelay s passed without a gain,
//   drops on a difficult landing and collapses on a wipeout.
// - FLOW starts when the gauge is full, or when the live combo multiplier
//   reaches FLOW_MODE.enterMultiplier (once per chain: re-armed when the
//   multiplier falls back under it).
// - While active it lasts FLOW_MODE.duration s; every gain extends it by
//   gain × FLOW_MODE.extendPerGauge s (capped at FLOW_MODE.maxTime), and each
//   FLOW_MODE.levelEvery s of gains (counted past the cap) deepens it a level.
//   A wipeout ends it at once; a difficult landing costs difficultCost s.
// - Per-mode effects (FLOW_RULES): Libre ×2 trick points, +8 u/s cap (+2 per
//   level), extra grounded acceleration and a small relic magnet; Voyage keeps
//   the speed and feel only (no score effect); Zen has no Flow at all.
/**
 * @typedef {object} FlowRule
 * @property {boolean} enabled
 * @property {number} score
 * @property {number} capBonus
 * @property {number} capPerLevel
 * @property {number} accel
 * @property {boolean} magnet
 */
/**
 * @typedef {object} Flow
 * @property {boolean} enabled
 * @property {number} gauge
 * @property {boolean} active
 * @property {number} timeLeft
 * @property {number} level
 * @property {number} count
 * @property {number} seconds
 * @property {number} total
 * @property {number} best
 * @property {number} idle
 * @property {number} extended
 * @property {boolean} armed
 * @property {'gauge' | 'combo' | null} trigger
 */

export const FLOW_MODE = Object.freeze({
    decay: 0.035,          // gauge per second, outside Flow
    decayDelay: 1.5,       // s after the last gain before the gauge decays
    difficultDrop: 0.25,   // gauge lost on a difficult landing
    wipeoutKeep: 0.3,      // gauge × this after a wipeout
    enterMultiplier: 4,    // a live ×4 chain also starts Flow
    duration: 8,           // s of Flow on entry
    extendPerGauge: 10,    // s of Flow per unit of gain while active (a trick ≈ +1 s)
    maxTime: 14,           // s: time left never exceeds this
    levelEvery: 5,         // s of accumulated extension per extra level
    maxLevel: 3,
    difficultCost: 2       // s lost on a difficult landing during Flow
});

// Gauge gains per source (0..1 of the gauge).
export const FLOW_GAIN = Object.freeze({
    flip: 0.1,             // per trick …
    turn: 0.07,            // … plus per rotation past the first
    reverse: 0.12,
    grab: 0.05,
    stretch: 0.07,
    grind: 0.08,
    cadence: 0.1,
    flipGrab: 0.06,
    named: 0.1,            // a named chain (Combo.chainCallout special)
    perfect: 0.05,         // perfect launch
    clean: 0.03,           // any clean landing
    boost: 0.03,           // down-face landing boost
    hazard: 0.05,          // obstacle / chasm cleared
    close: 0.08            // … « au ras ! »
});

/** @type {Readonly<Record<'libre' | 'voyage' | 'zen', Readonly<FlowRule>>>} */
export const FLOW_RULES = Object.freeze({
    libre: Object.freeze({ enabled: true, score: 2, capBonus: 8, capPerLevel: 2, accel: 1.6, magnet: true }),
    voyage: Object.freeze({ enabled: true, score: 1, capBonus: 4, capPerLevel: 1, accel: 0.8, magnet: true }),
    zen: Object.freeze({ enabled: false, score: 1, capBonus: 0, capPerLevel: 0, accel: 0, magnet: false })
});

/**
 * @param {string} mode
 * @returns {Readonly<FlowRule>}
 */
export function flowRules(mode) {
    return /** @type {Readonly<Record<string, Readonly<FlowRule>>>} */ (FLOW_RULES)[mode] ?? FLOW_RULES.libre;
}

// state.flow shape (documented contract for HUD / music / VFX):
// { enabled, gauge 0..1, active, timeLeft s, level 1..3 (0 when idle),
//   count (Flows this run), seconds (current Flow), total (s in Flow this run),
//   best (longest Flow s), idle (s since the last gain), extended (s of gains in
//   the current Flow, uncapped), armed (the ×4 trigger is armed), trigger ('gauge' | 'combo') }
/** @param {boolean} [enabled] */
export function createFlow(enabled = true) {
    return resetFlow(/** @type {Flow} */ ({}), enabled);
}

/**
 * @param {Flow} flow
 * @param {boolean} [enabled]
 */
export function resetFlow(flow, enabled = true) {
    flow.enabled = enabled;
    flow.gauge = 0;
    flow.active = false;
    flow.timeLeft = 0;
    flow.level = 0;
    flow.count = 0;
    flow.seconds = 0;
    flow.total = 0;
    flow.best = 0;
    flow.idle = 0;
    flow.extended = 0;
    flow.armed = true;
    flow.trigger = null;
    return flow;
}

// Adds a gain (a FLOW_GAIN value or a sum of them). Outside Flow it fills the
// gauge; inside it extends the time left. Returns the seconds added in Flow.
/**
 * @param {Flow} flow
 * @param {number} amount
 */
export function flowGain(flow, amount) {
    if (!flow.enabled || !(amount > 0)) return 0;
    flow.idle = 0;
    if (!flow.active) {
        flow.gauge = Math.min(1, flow.gauge + amount);
        return 0;
    }
    const before = flow.timeLeft;
    flow.timeLeft = Math.min(FLOW_MODE.maxTime, flow.timeLeft + amount * FLOW_MODE.extendPerGauge);
    const added = flow.timeLeft - before;
    // Depth counts every gain, even past the maxTime cap (chaining deepens the Flow).
    flow.extended += amount * FLOW_MODE.extendPerGauge;
    flow.level = Math.min(FLOW_MODE.maxLevel, 1 + Math.floor(flow.extended / FLOW_MODE.levelEvery));
    flow.gauge = Math.min(1, flow.timeLeft / FLOW_MODE.duration);
    return added;
}

// A difficult landing ('difficult') or a wipeout ('wipeout'). Returns true
// when it ended an active Flow (the caller emits flow:end).
/**
 * @param {Flow} flow
 * @param {'difficult' | 'wipeout'} kind
 */
export function flowBreak(flow, kind) {
    if (!flow.enabled) return false;
    if (kind === 'wipeout') {
        if (flow.active) {
            endFlow(flow);
            flow.gauge = 0;
            return true;
        }
        flow.gauge *= FLOW_MODE.wipeoutKeep;
        return false;
    }
    if (flow.active) {
        flow.timeLeft = Math.max(0, flow.timeLeft - FLOW_MODE.difficultCost);
        flow.gauge = Math.min(1, flow.timeLeft / FLOW_MODE.duration);
        return false;   // the tick ends it if the time ran out (reason 'timeout')
    }
    flow.gauge = Math.max(0, flow.gauge - FLOW_MODE.difficultDrop);
    return false;
}

/** @param {Flow} flow */
function endFlow(flow) {
    flow.active = false;
    flow.timeLeft = 0;
    flow.level = 0;
    flow.best = Math.max(flow.best, flow.seconds);
    flow.extended = 0;
}

// Once per fixed step. multiplier: the live combo multiplier (0 without a
// chain). Returns 'start' | 'end' | null (the caller emits flow:start / :end).
/**
 * @param {Flow} flow
 * @param {number} delta
 * @param {number} [multiplier]
 * @returns {'start' | 'end' | null}
 */
export function flowTick(flow, delta, multiplier = 0) {
    if (!flow.enabled) return null;
    if (multiplier < FLOW_MODE.enterMultiplier) flow.armed = true;
    if (flow.active) {
        flow.timeLeft -= delta;
        flow.seconds += delta;
        flow.total += delta;
        if (flow.timeLeft <= 0) {
            endFlow(flow);
            flow.gauge = 0;
            return 'end';
        }
        flow.gauge = Math.min(1, flow.timeLeft / FLOW_MODE.duration);
        return null;
    }
    const byCombo = flow.armed && multiplier >= FLOW_MODE.enterMultiplier;
    if (flow.gauge >= 1 - 1e-9 || byCombo) {
        if (byCombo) flow.armed = false;
        flow.active = true;
        flow.trigger = byCombo && flow.gauge < 1 - 1e-9 ? 'combo' : 'gauge';
        flow.timeLeft = FLOW_MODE.duration;
        flow.level = 1;
        flow.seconds = 0;
        flow.extended = 0;
        flow.gauge = 1;
        flow.count++;
        return 'start';
    }
    flow.idle += delta;
    if (flow.idle > FLOW_MODE.decayDelay) flow.gauge = Math.max(0, flow.gauge - FLOW_MODE.decay * delta);
    return null;
}

// Speed-cap bonus (u/s) for the rules of the run's mode; 0 outside Flow.
/**
 * @param {Flow} flow
 * @param {Readonly<FlowRule>} rules
 */
export function flowCapBonus(flow, rules) {
    if (!flow.active || !rules.enabled) return 0;
    return rules.capBonus + rules.capPerLevel * Math.max(0, flow.level - 1);
}
