// @ts-check
// Horizons 3.0 Flow V3 (GameplayAgent) — the sandstorm front that chases the
// rider in Libre. Pure and deterministic: no DOM, audio or Three.js, nothing
// allocated per tick. runtime/Simulation.js ("Flow V3") ticks it once per fixed
// step, pushes it back on good play and ends the run when it catches the rider
// (reason 'storm'); Voyage and Zen never have one (vision.md: no run end there).
//
// Model (world x, u = m):
// - storm.x advances at storm.speed. During the first STORM.grace s the front
//   only forms (graceSpeed); then, with τ = t − grace, it ramps
//   baseSpeed + ramp·τ + rampAccel·τ², capped at maxSpeed, plus tierSpeed per
//   difficulty tier above tierFrom (WorldSequence tiers 0..4: +0.8 vertige,
//   +1.6 expert). Flow mode slows it (× flowFactor): the strong push.
// - The lead a rider can build is capped: maxGap − gapShrink·τ, never under
//   minGap (stormMaxGap), so the tension keeps rising even for experts.
// - V6 retune (ISS-042): riders are much faster since the V6 pump (average
//   human ≈ 20 u/s, crest rhythm ≈ 34, tricksters 41–45), so the front ramps
//   harder (≈ 11 u/s at 1 min of chase, 14 at 2, 18 at 3, 31 at 5, 48 from
//   ≈ 7.3 min), may exceed the 40 u/s cap late (only Flow's raised cap
//   outruns it; Flow slows it × 0.85 instead of × 0.55) and the lead cap
//   shrinks to 90 u. Table: .opencode/notes/agents/gameplay.md « V6 ».
// - gap = rider x − storm x; danger = 1 − gap / dangerRange (clamped 0..1).
// - Good play pushes it back (pushStorm, STORM.push per source); wipeouts and
//   difficult landings let it surge (surgeStorm, STORM.surge), slow riding lets
//   it close in by itself.
// - Fair and telegraphed: warn levels at STORM.warn danger thresholds (with
//   hysteresis), then a « last chance » window: inside lastChanceGap the front
//   closes at most lastChanceClose u/s faster than the rider, so there are
//   always ≥ lastChanceGap / lastChanceClose s to answer, and a surge never
//   crosses into that window (it stops at its edge).
export const STORM = Object.freeze({
    startGap: 60,          // u behind the spawn
    grace: 35,             // s of free riding while the front forms
    graceSpeed: 3,         // u/s while forming
    baseSpeed: 9,          // u/s when the chase starts …
    ramp: 0.02,            // … + this per second …
    rampAccel: 0.00018,    // … + this per second² (the chase tightens over time) …
    maxSpeed: 48,          // … up to this (above the 40 cap: late, only Flow outruns it) …
    tierSpeed: 0.8,        // … + this per difficulty tier above tierFrom (expert +1.6)
    tierFrom: 2,
    flowFactor: 0.85,      // speed × this while the rider is in Flow
    maxGap: 220,           // u: the front never lags further behind …
    gapShrink: 0.2,        // … minus this per second of chase …
    minGap: 90,            // … down to this
    dangerRange: 120,      // u: danger 0 beyond, 1 at contact
    warn: Object.freeze([0.5, 0.8]),   // danger thresholds of warn levels 1 and 2
    warnHysteresis: 0.25,
    lastChanceGap: 12,     // u
    lastChanceClose: 4,    // u/s max closing speed inside the window (≥ 3 s)
    push: Object.freeze({ trick: 8, turn: 6, perfect: 4, clean: 2, hazard: 5, close: 9, named: 10, flowStart: 30 }),
    surge: Object.freeze({ wipeout: 5, difficult: 3 })
});

/** @typedef {typeof STORM} StormParams */

// Codes returned by updateStorm (the runtime emits storm:warn / storm:caught).
export const STORM_EVENT = Object.freeze({ none: 0, warn: 1, lastChance: 2, caught: 3, calm: 4 });

// state.storm shape (contract for HUD / VFX / music):
// { enabled, active, x, speed, gap, danger 0..1, warn 0|1|2, lastChance, caught,
//   closest (smallest gap seen), pushed (u pushed back this run), surged,
//   params (the constants in use: STORM, or a tuning copy of the same shape) }
// V6 (ISS-038): `active` is false while the front only forms (the first
// params.grace s): danger stays 0 and no warning fires, so the HUD meter and the
// storm VFX / audio can stay neutral or hidden until the chase really starts.
// x / gap / speed keep moving meanwhile (the wall may be drawn far behind).
/**
 * @typedef {object} StormState
 * @property {StormParams} params
 * @property {boolean} enabled
 * @property {boolean} active
 * @property {number} x
 * @property {number} speed
 * @property {number} gap
 * @property {number} danger
 * @property {number} warn
 * @property {boolean} lastChance
 * @property {boolean} caught
 * @property {number} closest
 * @property {number} pushed
 * @property {number} surged
 */

/**
 * @param {boolean} [enabled]
 * @param {number} [riderX]
 * @param {StormParams} [params]
 * @returns {StormState}
 */
export function createStorm(enabled = true, riderX = 0, params = STORM) {
    return resetStorm(/** @type {StormState} */ ({}), enabled, riderX, params);
}

/**
 * @param {StormState} storm
 * @param {boolean} [enabled]
 * @param {number} [riderX]
 * @param {StormParams} [params]
 */
export function resetStorm(storm, enabled = true, riderX = 0, params = STORM) {
    storm.params = params;
    storm.enabled = enabled;
    storm.active = false;
    storm.x = riderX - params.startGap;
    storm.speed = 0;
    storm.gap = params.startGap;
    storm.danger = 0;
    storm.warn = 0;
    storm.lastChance = false;
    storm.caught = false;
    storm.closest = params.startGap;
    storm.pushed = 0;
    storm.surged = 0;
    return storm;
}

/** @param {number} gap @param {StormParams} [params] */
export function dangerOf(gap, params = STORM) {
    return Math.max(0, Math.min(1, 1 - gap / params.dangerRange));
}

// Front speed (u/s) at `seconds` of run and difficulty `tier`, before Flow.
/** @param {number} seconds @param {number} [tier] @param {StormParams} [params] */
export function stormSpeed(seconds, tier = 0, params = STORM) {
    if (seconds < params.grace) return params.graceSpeed;
    const chase = seconds - params.grace;
    return Math.min(params.maxSpeed, params.baseSpeed + params.ramp * chase + (params.rampAccel ?? 0) * chase * chase)
        + params.tierSpeed * Math.max(0, tier - (params.tierFrom ?? 0));
}

// One fixed step, after the rider moved. Returns a STORM_EVENT code.
/**
 * @param {StormState} storm
 * @param {number} delta
 * @param {number} riderX
 * @param {number} riderSpeed
 * @param {number} seconds
 * @param {number} [tier]
 * @param {boolean} [flowActive]
 */
export function updateStorm(storm, delta, riderX, riderSpeed, seconds, tier = 0, flowActive = false) {
    if (!storm.enabled || storm.caught) return STORM_EVENT.none;
    const params = storm.params ?? STORM;
    const wasActive = storm.active;
    storm.active = seconds >= params.grace;
    // The chase starts: closest measures from here (not the spawn gap).
    if (storm.active && !wasActive) storm.closest = riderX - storm.x;
    storm.speed = stormSpeed(seconds, tier, params) * (flowActive ? params.flowFactor : 1);
    let advance = storm.speed * delta;
    const gapBefore = riderX - storm.x;
    // Last chance: inside the window the front gains at most lastChanceClose u/s.
    if (gapBefore <= params.lastChanceGap) advance = Math.min(advance, (Math.max(0, riderSpeed) + params.lastChanceClose) * delta);
    storm.x = Math.max(storm.x + advance, riderX - stormMaxGap(seconds, params));
    return settle(storm, riderX);
}

// The longest lead the rider can build shrinks as the chase goes on (tension
// keeps rising even for a rider far faster than the front): maxGap − gapShrink·τ,
// never under minGap.
/** @param {number} seconds @param {StormParams} [params] */
export function stormMaxGap(seconds, params = STORM) {
    const chase = Math.max(0, seconds - params.grace);
    return Math.max(params.minGap ?? params.maxGap, params.maxGap - (params.gapShrink ?? 0) * chase);
}

// Gap and danger only (push / surge): warn transitions are announced by the next tick.
// During the grace (not active) danger stays 0 and closest is not recorded.
/** @param {StormState} storm @param {number} riderX */
function measure(storm, riderX) {
    storm.gap = riderX - storm.x;
    if (!storm.active) {
        storm.danger = 0;
        return;
    }
    storm.danger = dangerOf(storm.gap, storm.params ?? STORM);
    if (storm.gap < storm.closest) storm.closest = storm.gap;
}

/** @param {StormState} storm @param {number} riderX */
function settle(storm, riderX) {
    const params = storm.params ?? STORM;
    measure(storm, riderX);
    if (!storm.active) return STORM_EVENT.none;
    if (storm.gap <= 0) {
        storm.gap = 0;
        storm.caught = true;
        return STORM_EVENT.caught;
    }
    if (!storm.lastChance && storm.gap <= params.lastChanceGap) {
        storm.lastChance = true;
        storm.warn = params.warn.length;
        return STORM_EVENT.lastChance;
    }
    if (storm.lastChance && storm.gap > params.lastChanceGap * 1.5) storm.lastChance = false;
    const warn = params.warn;
    if (storm.warn < warn.length && storm.danger >= warn[storm.warn]) {
        storm.warn++;
        return STORM_EVENT.warn;
    }
    if (storm.warn > 0 && storm.danger < warn[storm.warn - 1] - params.warnHysteresis) {
        storm.warn--;
        return storm.warn === 0 ? STORM_EVENT.calm : STORM_EVENT.none;
    }
    return STORM_EVENT.none;
}

// Good play: the front falls back by `meters` (never beyond maxGap).
/** @param {StormState} storm @param {number} meters @param {number} riderX @param {number} [seconds] */
export function pushStorm(storm, meters, riderX, seconds = 0) {
    if (!storm.enabled || storm.caught || !(meters > 0)) return 0;
    const before = storm.x;
    storm.x = Math.max(storm.x - meters, riderX - stormMaxGap(seconds, storm.params ?? STORM));
    const moved = before - storm.x;
    storm.pushed += moved;
    measure(storm, riderX);
    return moved;
}

// A mistake: the front jumps closer by `meters`, but never into the last-chance
// window (a fall is punished, it is never an instant catch).
/** @param {StormState} storm @param {number} meters @param {number} riderX */
export function surgeStorm(storm, meters, riderX) {
    if (!storm.enabled || storm.caught || !(meters > 0)) return 0;
    const edge = riderX - (storm.params ?? STORM).lastChanceGap * 1.5;
    if (storm.x >= edge) return 0;
    const before = storm.x;
    storm.x = Math.min(storm.x + meters, edge);
    storm.surged += storm.x - before;
    measure(storm, riderX);
    return storm.x - before;
}
