// The sandstorm that chases the rider in Libre. Pure: the simulation ticks it on every step, pushes it back on good play,
// and ends the run when it catches the rider.
//
// - For STORM.grace seconds the front only forms. Then it speeds up with time and with the difficulty tier; Flow slows it.
// - The lead that a rider can build is capped, and the cap shrinks with time (stormMaxGap): the tension rises even for an
//   expert. Late in a run the front goes faster than the cap of the rider, and only Flow outruns it.
// - danger = 1 − gap / dangerRange, between 0 and 1.
// - Good play pushes it back (STORM.push), a fall or a difficult landing lets it surge (STORM.surge), a slow rider lets it
//   come.
// - It is fair: two warnings, then a « last chance » window, inside which the front gains lastChanceClose u/s at most.
//   There are always three seconds to answer, and a surge stops at the edge of the window.
export const STORM = Object.freeze({
    startGap: 60, // u behind the spawn
    grace: 35, // s of free riding while the front forms
    graceSpeed: 3, // u/s while forming
    baseSpeed: 9, // u/s when the chase starts …
    ramp: 0.02, // … + this per second …
    rampAccel: 0.00018, // … + this per second² (the chase tightens over time) …
    maxSpeed: 48, // … up to this (above the 40 cap: late, only Flow outruns it) …
    tierSpeed: 0.8, // … + this per difficulty tier above tierFrom (expert +1.6)
    tierFrom: 2,
    flowFactor: 0.85, // speed × this while the rider is in Flow
    maxGap: 220, // u: the front never lags further behind …
    gapShrink: 0.2, // … minus this per second of chase …
    minGap: 90, // … down to this
    dangerRange: 120, // u: danger 0 beyond, 1 at contact
    warn: Object.freeze([0.5, 0.8]), // danger thresholds of warn levels 1 and 2
    warnHysteresis: 0.25,
    lastChanceGap: 12, // u
    lastChanceClose: 4, // u/s max closing speed inside the window (≥ 3 s)
    push: Object.freeze({ trick: 8, turn: 6, perfect: 4, clean: 2, hazard: 5, close: 9, named: 10, flowStart: 30 }),
    surge: Object.freeze({ wipeout: 5, difficult: 3 }),
});

export type StormParams = typeof STORM;

// Codes returned by updateStorm (the runtime emits storm:warn / storm:caught).
export const STORM_EVENT = Object.freeze({ none: 0, warn: 1, lastChance: 2, caught: 3, calm: 4 });

// state.storm shape (contract for HUD / VFX / music):
// { enabled, active, x, speed, gap, danger 0..1, warn 0|1|2, lastChance, caught,
//   closest (smallest gap seen), pushed (u pushed back this run), surged,
//   params (the constants in use: STORM, or a tuning copy of the same shape) }
// `active` is false while the front only forms (the first
// params.grace s): danger stays 0 and no warning fires, so the HUD meter and the
// storm VFX / audio can stay neutral or hidden until the chase really starts.
// x / gap / speed keep moving meanwhile (the wall may be drawn far behind).
export function createStorm(enabled = true, riderX = 0, params: StormParams = STORM) {
    const gap: number = params.startGap;
    return {
        params,
        enabled,
        active: false,
        x: riderX - gap,
        speed: 0,
        gap,
        danger: 0,
        warn: 0,
        lastChance: false,
        caught: false,
        closest: gap,
        pushed: 0,
        surged: 0,
    };
}
export type Storm = ReturnType<typeof createStorm>;

export function dangerOf(gap: number, params: StormParams = STORM) {
    return Math.max(0, Math.min(1, 1 - gap / params.dangerRange));
}

// Front speed (u/s) at `seconds` of run and difficulty `tier`, before Flow.
export function stormSpeed(seconds: number, tier = 0, params: StormParams = STORM) {
    if (seconds < params.grace) return params.graceSpeed;
    const chase = seconds - params.grace;
    return (
        Math.min(params.maxSpeed, params.baseSpeed + params.ramp * chase + params.rampAccel * chase * chase) +
        params.tierSpeed * Math.max(0, tier - params.tierFrom)
    );
}

// One fixed step, after the rider moved. Returns a STORM_EVENT code.
export function updateStorm(
    storm: Storm,
    delta: number,
    riderX: number,
    riderSpeed: number,
    seconds: number,
    tier = 0,
    flowActive = false
) {
    if (!storm.enabled || storm.caught) return STORM_EVENT.none;
    const params = storm.params;
    const wasActive = storm.active;
    storm.active = seconds >= params.grace;
    // The chase starts: closest measures from here (not the spawn gap).
    if (storm.active && !wasActive) storm.closest = riderX - storm.x;
    storm.speed = stormSpeed(seconds, tier, params) * (flowActive ? params.flowFactor : 1);
    let advance = storm.speed * delta;
    const gapBefore = riderX - storm.x;
    // Last chance: inside the window the front gains at most lastChanceClose u/s.
    if (gapBefore <= params.lastChanceGap)
        advance = Math.min(advance, (Math.max(0, riderSpeed) + params.lastChanceClose) * delta);
    storm.x = Math.max(storm.x + advance, riderX - stormMaxGap(seconds, params));
    return settle(storm, riderX);
}

// The longest lead the rider can build shrinks as the chase goes on (tension
// keeps rising even for a rider far faster than the front): maxGap − gapShrink·τ,
// never under minGap.
export function stormMaxGap(seconds: number, params: StormParams = STORM) {
    const chase = Math.max(0, seconds - params.grace);
    return Math.max(params.minGap, params.maxGap - params.gapShrink * chase);
}

// Gap and danger only (push / surge): warn transitions are announced by the next tick.
// During the grace (not active) danger stays 0 and closest is not recorded.
function measure(storm: Storm, riderX: number) {
    storm.gap = riderX - storm.x;
    if (!storm.active) {
        storm.danger = 0;
        return;
    }
    storm.danger = dangerOf(storm.gap, storm.params);
    if (storm.gap < storm.closest) storm.closest = storm.gap;
}

function settle(storm: Storm, riderX: number) {
    const params = storm.params;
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
    const nextWarn = warn[storm.warn];
    if (storm.warn < warn.length && nextWarn !== undefined && storm.danger >= nextWarn) {
        storm.warn++;
        return STORM_EVENT.warn;
    }
    const passedWarn = warn[storm.warn - 1];
    if (storm.warn > 0 && passedWarn !== undefined && storm.danger < passedWarn - params.warnHysteresis) {
        storm.warn--;
        return storm.warn === 0 ? STORM_EVENT.calm : STORM_EVENT.none;
    }
    return STORM_EVENT.none;
}

// Good play: the front falls back by `meters` (never beyond maxGap).
export function pushStorm(storm: Storm, meters: number, riderX: number, seconds = 0) {
    if (!storm.enabled || storm.caught || !(meters > 0)) return 0;
    const before = storm.x;
    storm.x = Math.max(storm.x - meters, riderX - stormMaxGap(seconds, storm.params));
    const moved = before - storm.x;
    storm.pushed += moved;
    measure(storm, riderX);
    return moved;
}

// A mistake: the front jumps closer by `meters`, but never into the last-chance
// window (a fall is punished, it is never an instant catch).
export function surgeStorm(storm: Storm, meters: number, riderX: number) {
    if (!storm.enabled || storm.caught || !(meters > 0)) return 0;
    const edge = riderX - storm.params.lastChanceGap * 1.5;
    if (storm.x >= edge) return 0;
    const before = storm.x;
    storm.x = Math.min(storm.x + meters, edge);
    storm.surged += storm.x - before;
    measure(storm, riderX);
    return storm.x - before;
}
