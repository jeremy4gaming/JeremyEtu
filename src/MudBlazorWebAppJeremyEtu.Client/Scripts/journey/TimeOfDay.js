// @ts-check
// Pure time-of-day clock (no three.js, no DOM): a function of the distance
// travelled only, so it is deterministic, order-independent and Node-testable.
// Environment.js turns these factors into sky, light and fog; tests live in
// tests/journey-environment.test.mjs.
//
// History: the cycle used to be `night = smoothstep(.62, .85, t)` with
// `t = (x / 3500) % 1`, so full night cut straight back to day every 3500 u.
// Night now fades out over t in [.93, 1) and a rose dawn glow bridges the wrap.
// For t < .93 (the first 3255 u of every run) every factor is bit-identical
// to the historical curve.

/** @typedef {{ t: number, cycle: number, sunset: number, night: number, dawn: number }} DayClock */
/** @typedef {{ r: number, g: number, b: number }} RgbLike */
/** @typedef {{ sunset: number, night: number, dawn: number }} TimePreset */
/**
 * @typedef {object} TimeOverride
 * @property {TimePreset | null} target
 * @property {number} progress
 * @property {number} mix
 * @property {number} sunset
 * @property {number} night
 * @property {number} dawn
 * @property {number} fromMix
 * @property {number} fromSunset
 * @property {number} fromNight
 * @property {number} fromDawn
 * @property {number} toMix
 * @property {number} toSunset
 * @property {number} toNight
 * @property {number} toDawn
 */

export const DAY_LENGTH = 3500;

// Linear working-space colours shared by the sky shader and the CPU fog copy.
export const SUNSET_HUE = Object.freeze([0.98, 0.43, 0.31]);
// Dawn reuses the sunset horizon term with a cooler rose hue.
export const DAWN_HUE = Object.freeze([0.93, 0.5, 0.6]);
export const NIGHT_HUE = Object.freeze([0.025, 0.065, 0.16]);
// Strength of the horizon glow (sunset/dawn) and of the night tint in the sky.
export const HORIZON_TINT = 0.42;
export const NIGHT_TINT = 0.84;

// Same formula as THREE.MathUtils.smoothstep(x, min, max), so the historical
// values stay bit-identical.
/**
 * @param {number} x
 * @param {number} min
 * @param {number} max
 */
export function smoothstep(x, min, max) {
    if (x <= min) return 0;
    if (x >= max) return 1;
    const k = (x - min) / (max - min);
    return k * k * (3 - 2 * k);
}

// Cyclic clock t in [0, 1). Identical to the historical `(x / 3500) % 1` for x >= 0.
/** @param {number} distance */
export function timeOfDay(distance) {
    const t = (distance / DAY_LENGTH) % 1;
    return t < 0 ? t + 1 : t;
}

// Writes { t, cycle, sunset, night, dawn } into `out` (no allocation when an
// object is passed). Caps are per biome (1 = historical; ruins: night .35,
// sunset .15, and dawn shares the sunset cap).
/**
 * @param {number} distance
 * @param {number} [sunsetCap]
 * @param {number} [nightCap]
 * @param {DayClock} [out]
 * @returns {DayClock}
 */
export function dayCycle(distance, sunsetCap = 1, nightCap = 1, out = /** @type {DayClock} */ ({})) {
    const t = timeOfDay(distance);
    const cycle = Math.floor(distance / DAY_LENGTH);
    const sunset = smoothstep(t, 0.32, 0.56) * (1 - smoothstep(t, 0.67, 0.82));
    // `1 - smoothstep(t, .93, 1)` is exactly 1 below .93: historical values kept.
    const night = smoothstep(t, 0.62, 0.85) * (1 - smoothstep(t, 0.93, 1));
    // Signed distance to the wrap, in cycles: s in [-.5, .5).
    const s = t >= 0.5 ? t - 1 : t;
    // Rises while night lifts (t .93 -> .99), holds across the wrap, fades by
    // t = .08 of the next cycle. The very start of a run (cycle 0, s >= 0) has
    // no preceding night, so no dawn: a run still opens in plain daylight.
    const dawn = cycle <= 0 && s >= 0 ? 0 : smoothstep(s, -0.07, -0.01) * (1 - smoothstep(s, 0.01, 0.08));
    out.t = t;
    out.cycle = cycle;
    out.sunset = Math.min(sunsetCap, sunset);
    out.night = Math.min(nightCap, night);
    out.dawn = Math.min(sunsetCap, dawn);
    return out;
}

// CPU copy of the sky shader at the horizon (uv.y < .1, where clouds, stars
// and the sun disc are zero): bottom -> sunset glow -> dawn glow -> night.
// `out` and `bottom` are { r, g, b } (THREE.Color works); `out` may be `bottom`.
/**
 * @template {RgbLike} T
 * @param {T} out
 * @param {RgbLike} bottom
 * @param {number} sunset
 * @param {number} dawn
 * @param {number} night
 * @returns {T}
 */
export function horizonColor(out, bottom, sunset, dawn, night) {
    let r = bottom.r, g = bottom.g, b = bottom.b;
    const glow = sunset * HORIZON_TINT;
    r += (SUNSET_HUE[0] - r) * glow; g += (SUNSET_HUE[1] - g) * glow; b += (SUNSET_HUE[2] - b) * glow;
    const rose = dawn * HORIZON_TINT;
    r += (DAWN_HUE[0] - r) * rose; g += (DAWN_HUE[1] - g) * rose; b += (DAWN_HUE[2] - b) * rose;
    const dark = night * NIGHT_TINT;
    r += (NIGHT_HUE[0] - r) * dark; g += (NIGHT_HUE[1] - g) * dark; b += (NIGHT_HUE[2] - b) * dark;
    out.r = r; out.g = g; out.b = b;
    return out;
}

// Phase offsets for world-space sine patterns: sin(f * x) is evaluated as
// sin(f * (x - origin) + phase) with origin a multiple of `wrap` and phase =
// (f * origin) mod 2pi computed here in float64. Keeps GPU sin() arguments
// small at any distance (float32 precision) with no visible seam.
export const PATTERN_WRAP = 2048;
const TAU = Math.PI * 2;

/**
 * @param {number} x
 * @param {number} [wrap]
 */
export function patternOrigin(x, wrap = PATTERN_WRAP) {
    return Math.floor(x / wrap) * wrap;
}

/**
 * @param {number} frequency
 * @param {number} origin
 */
export function patternPhase(frequency, origin) {
    const phase = (frequency * origin) % TAU;
    return phase < 0 ? phase + TAU : phase;
}

// ---------------------------------------------------------------------------
// Biome transitions (R2b): one environment per run blends look A -> look B by
// a scalar `blend` (0..1 across the 96 u transition zone, from Sequence.js).
// Far layers change before near ones: each layer maps the blend through
// 1 - (1 - b)^(1 + lead). Every curve is exactly 0 at b = 0 and exactly 1 at
// b = 1 (so start and end of a transition never pop) and a larger lead runs
// ahead of a smaller one everywhere in between.
export const LAYER_LEADS = Object.freeze({
    sky: 1.4, ridgeFar: 1, ridgeMid: 0.65, light: 0.5, ridgeNear: 0.3, ground: 0
});

/**
 * @param {number} blend
 * @param {number} [lead]
 */
export function layerBlend(blend, lead = 0) {
    const b = blend > 0 ? (blend < 1 ? blend : 1) : 0;
    if (b === 0 || b === 1 || lead === 0) return b;
    return 1 - Math.pow(1 - b, 1 + lead);
}

// ---------------------------------------------------------------------------
// Chapter time override (Voyage): a named time of day replaces the distance
// clock. Presets are clock factors before the biome caps (ruins keep night
// <= .35). Changes are eased with a smoothstep over TIME_EASE_SECONDS from the
// value currently shown (C1-continuous, also when retargeted mid-way); `null`
// fades back to the distance clock.
export const TIME_EASE_SECONDS = 3.5;
/** @type {Readonly<Record<string, Readonly<TimePreset>>>} */
export const TIME_PRESETS = Object.freeze({
    'aube': Object.freeze({ sunset: 0, night: 0.12, dawn: 0.9 }),
    'jour': Object.freeze({ sunset: 0, night: 0, dawn: 0 }),
    'crépuscule': Object.freeze({ sunset: 1, night: 0.18, dawn: 0 }),
    'nuit': Object.freeze({ sunset: 0, night: 1, dawn: 0 }),
    // The finale's dawn: fuller and warmer than the first one.
    'aube retrouvée': Object.freeze({ sunset: 0.3, night: 0, dawn: 1 })
});

/**
 * @param {unknown} name
 * @returns {Readonly<TimePreset> | null}
 */
export function timePreset(name) {
    if (typeof name !== 'string') return null;
    const key = name.normalize('NFC').trim().toLowerCase();
    return Object.hasOwn(TIME_PRESETS, key) ? TIME_PRESETS[key] : null;
}

/** @returns {TimeOverride} */
export function createTimeOverride() {
    return { target: null, progress: 1, mix: 0, sunset: 0, night: 0, dawn: 0,
        fromMix: 0, fromSunset: 0, fromNight: 0, fromDawn: 0,
        toMix: 0, toSunset: 0, toNight: 0, toDawn: 0 };
}

// Returns true when the target changed. `immediate` snaps (run start).
/**
 * @param {TimeOverride} state
 * @param {unknown} name
 * @param {boolean} [immediate]
 */
export function setTimeTarget(state, name, immediate = false) {
    const preset = timePreset(name);
    if (preset === state.target && !immediate) return false;
    if (preset && state.mix === 0) {
        // Entering from the free clock: only the override weight ramps.
        state.sunset = preset.sunset; state.night = preset.night; state.dawn = preset.dawn;
    }
    state.target = preset;
    state.fromMix = state.mix; state.fromSunset = state.sunset; state.fromNight = state.night; state.fromDawn = state.dawn;
    state.toMix = preset ? 1 : 0;
    // Leaving (null): hold the factors, fade the weight out.
    state.toSunset = preset ? preset.sunset : state.sunset;
    state.toNight = preset ? preset.night : state.night;
    state.toDawn = preset ? preset.dawn : state.dawn;
    state.progress = 0;
    if (immediate) advanceTimeOverride(state, Infinity);
    return true;
}

/**
 * @param {TimeOverride} state
 * @param {number} deltaTime
 * @param {number} [seconds]
 */
export function advanceTimeOverride(state, deltaTime, seconds = TIME_EASE_SECONDS) {
    if (state.progress >= 1) return state;
    state.progress = deltaTime > 0 ? Math.min(1, state.progress + deltaTime / seconds) : state.progress;
    const e = smoothstep(state.progress, 0, 1);
    state.mix = state.fromMix + (state.toMix - state.fromMix) * e;
    state.sunset = state.fromSunset + (state.toSunset - state.fromSunset) * e;
    state.night = state.fromNight + (state.toNight - state.fromNight) * e;
    state.dawn = state.fromDawn + (state.toDawn - state.fromDawn) * e;
    return state;
}

// Mixes the override into the clock factors written by dayCycle (in place).
/**
 * @template {{ sunset: number, night: number, dawn: number }} T
 * @param {TimeOverride} state
 * @param {T} clock
 * @param {number} [sunsetCap]
 * @param {number} [nightCap]
 * @returns {T}
 */
export function applyTimeOverride(state, clock, sunsetCap = 1, nightCap = 1) {
    const w = state.mix;
    if (w === 0) return clock;
    clock.sunset = Math.min(sunsetCap, clock.sunset + (state.sunset - clock.sunset) * w);
    clock.night = Math.min(nightCap, clock.night + (state.night - clock.night) * w);
    clock.dawn = Math.min(sunsetCap, clock.dawn + (state.dawn - clock.dawn) * w);
    return clock;
}

// ---------------------------------------------------------------------------
// Parallax far layers (orthographic camera: depth gives no parallax). The three
// GLB ridges are camera-scrolled strips, one InstancedMesh each (1 draw per layer
// instead of one per live chunk): apparent scroll = factor x camera motion.
// Far (ridge 0, z -48) to near (ridge 2, z -19). Vertically still world-locked.
export const PARALLAX_FACTORS = Object.freeze([0.2, 0.4, 0.65]);
export const PARALLAX_TILE = 48;
export const PARALLAX_TILES = 6;

// Visible tile range of a layer: { offset (mesh x), count } written into `out`.
/**
 * @param {number} cameraX
 * @param {number} left
 * @param {number} right
 * @param {number} factor
 * @param {{ offset: number, count: number }} [out]
 */
export function parallaxLayout(cameraX, left, right, factor, out = { offset: 0, count: 0 }) {
    const first = Math.floor((cameraX * factor + left) / PARALLAX_TILE);
    const last = Math.floor((cameraX * factor + right) / PARALLAX_TILE);
    out.offset = cameraX * (1 - factor) + first * PARALLAX_TILE;
    out.count = Math.min(PARALLAX_TILES, last - first + 1);
    return out;
}

// ---------------------------------------------------------------------------
// Horizons 3.0 Flow V4 (CameraAgent): dynamic orthographic zoom. Camera.js
// zooms out to ~1.45× the resting frustum (speed look-ahead, big airs, Flow),
// so the camera-attached sky plane is refitted to the *zoomed* frustum every
// frame (half extents: the Sky_gradient template is 2 × 2) instead of the
// resting size: its gradient, sun and stars stay screen-fixed and no zoom (nor
// photo zoom-in) ever shows its edge. At rest this is exactly the historical
// Environment.resize size. The parallax strips already follow the zoomed range
// (parallaxLayout gets camera.left / zoom): PARALLAX_TILES × PARALLAX_TILE =
// 288 u covers any view up to 240 u wide (a 32:9 screen at 26 u is 92 u).
/**
 * @param {number} left
 * @param {number} right
 * @param {number} top
 * @param {number} bottom
 * @param {number} zoom
 * @param {{ x: number, y: number }} [out]
 */
export function skyPlaneScale(left, right, top, bottom, zoom, out = { x: 1, y: 1 }) {
    const z = zoom > 0 ? zoom : 1;
    out.x = (right - left) / (2 * z);
    out.y = (top - bottom) / (2 * z);
    return out;
}

// Sun shadow frustum half-width (u) for a visible width: the historical ±18
// at rest, widened with the zoom (bounded: shadow-map texel density).
export const SHADOW_HALF_WIDTH = Object.freeze([18, 26]);
/** @param {number} viewWidth */
export function shadowHalfWidth(viewWidth) {
    const half = viewWidth / 2 + 1;
    return half < SHADOW_HALF_WIDTH[0] ? SHADOW_HALF_WIDTH[0] : half > SHADOW_HALF_WIDTH[1] ? SHADOW_HALF_WIDTH[1] : half;
}
