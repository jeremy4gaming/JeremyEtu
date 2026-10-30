// @ts-check
// Only completed active-play intervals count. RAF paces presentation; physics
// remains fixed-step, independently of device refresh and internal resolution.
/**
 * @typedef {{ name: string, reducedEffects: boolean, streaks: number, banks: number, wildlife: number,
 *   visibilityFloor: number, surfaceSize: number, surfaceSizeWide: number }} EffectsTier
 * @typedef {{ pixelRatio: number, samples: number, elapsed: number, lastChange: number, fps: number,
 *   refreshRate: number, frameIntervals: number[], slowMeasurements: number, lowFps: boolean,
 *   tier: EffectsTier, tierMode: string | null, tierReason: string,
 *   tierNarrow?: boolean, tierLowFps?: boolean }} RenderQuality
 * @typedef {{ graphics?: string }} GraphicsSettings
 */

/** @returns {RenderQuality} */
export function createRenderQuality() {
    return { pixelRatio: 1, samples: 0, elapsed: 0, lastChange: 0, fps: 0, refreshRate: 0, frameIntervals: [],
        // Effects tier (R4): consecutive slow measurements at the lowest pixel
        // ratio latch `lowFps` for the session (never cleared, so the tier cannot
        // oscillate); `tier` / `tierMode` / `tierReason` are written by resolveEffectsTier.
        slowMeasurements: 0, lowFps: false, tier: EFFECT_TIERS.full, tierMode: null, tierReason: 'default' };
}

// Render at the display's native density, up to UHD. Avoid allocating an 8K
// framebuffer on a 4K HiDPI monitor (and keep mobile GPU memory in check).
/**
 * @param {number} width
 * @param {number} height
 * @param {number} devicePixelRatio
 * @param {boolean} [mobile]
 */
export function maximumPixelRatio(width, height, devicePixelRatio, mobile = false) {
    return Math.max(0.5, Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2,
        3840 / Math.max(1, width), 2160 / Math.max(1, height)));
}

// Lowest pixel ratio the adaptive loop steps down to (see measureRenderQuality).
const RATIO_FLOOR = 0.8;
// Slow measurements (2.5 s each) at the ratio floor before `lowFps` latches.
export const LOW_FPS_MEASUREMENTS = 3;

/**
 * @param {RenderQuality} quality
 * @param {number} deltaTime
 * @param {number} timestamp
 * @param {number} maximum
 * @returns {number | null}
 */
export function measureRenderQuality(quality, deltaTime, timestamp, maximum) {
    if (deltaTime <= 0 || deltaTime > 0.1) return null;
    if (quality.frameIntervals.length < 180) quality.frameIntervals.push(deltaTime);
    quality.samples++;
    quality.elapsed += deltaTime;
    if (quality.elapsed < 2.5) return null;
    quality.fps = Math.round(quality.samples / quality.elapsed);
    if (quality.frameIntervals.length >= 30) {
        const sorted = [...quality.frameIntervals].sort((left, right) => left - right);
        const interval = sorted[Math.floor(sorted.length * 0.2)];
        quality.refreshRate = Math.min(240, Math.round(1 / interval));
    }
    quality.samples = 0;
    quality.elapsed = 0;
    const refreshRate = quality.refreshRate || 60;
    // Already at the lowest resolution and still slow: effects must go down too.
    const floor = Math.min(RATIO_FLOOR, maximum);
    if (quality.fps < refreshRate * 0.82 && quality.pixelRatio <= floor + 0.001) {
        quality.slowMeasurements++;
        if (quality.slowMeasurements >= LOW_FPS_MEASUREMENTS) quality.lowFps = true;
    } else {
        quality.slowMeasurements = 0;
    }
    if (timestamp - quality.lastChange < 7000) return null;
    const target = quality.fps < refreshRate * 0.82
        ? Math.max(floor, quality.pixelRatio - 0.15)
        : quality.fps >= refreshRate * 0.95
            ? Math.min(maximum, quality.pixelRatio + 0.1)
            : quality.pixelRatio;
    if (Math.abs(target - quality.pixelRatio) < 0.05) return null;
    quality.pixelRatio = target;
    quality.lastChange = timestamp;
    return target;
}

// A resize or a return from the background may indicate a different display.
/** @param {RenderQuality} quality */
export function resetRefreshEstimate(quality) {
    quality.frameIntervals = [];
    quality.refreshRate = 0;
    quality.samples = 0;
    quality.elapsed = 0;
    quality.slowMeasurements = 0;
}

// ---------------------------------------------------------------------------
// Effects tier (R4, living-world § 6.1 "mobile tier"). Settings key `graphics`
// ('auto' | 'full' | 'reduced', default 'auto'): 'auto' picks `reduced` on narrow
// screens (< 700 px, the existing mobile heuristic), a coarse primary pointer or
// a latched low FPS. Everything but `surfaceSize` applies live; surface maps are
// sized when a level scene is built.
//   streaks / banks  weather particle live limits (Particles.createWeatherParticles)
//   wildlife         fauna density factor (runtime/Wildlife.js: flock, perch, skinks, motes)
//   visibilityFloor  lower bound of the weather visibility (fog, haze, dense visuals)
//   surfaceSize      sand / rock bump maps (single-channel R8, SurfaceTextures.js);
//                    `surfaceSizeWide` is the full-tier size from 1200 px up
export const GRAPHICS_MODES = Object.freeze(['auto', 'full', 'reduced']);
export const EFFECT_TIERS = Object.freeze({
    full: Object.freeze({ name: 'full', reducedEffects: false, streaks: 220, banks: 5, wildlife: 1,
        visibilityFloor: 0, surfaceSize: 1024, surfaceSizeWide: 2048 }),
    reduced: Object.freeze({ name: 'reduced', reducedEffects: true, streaks: 110, banks: 3, wildlife: 0.5,
        visibilityFloor: 0.5, surfaceSize: 1024, surfaceSizeWide: 1024 })
});
export const NARROW_WIDTH = 700;
const WIDE_SURFACE_WIDTH = 1200;

/**
 * @param {GraphicsSettings | null | undefined} settings
 * @returns {string}
 */
export function graphicsMode(settings) {
    const mode = settings?.graphics;
    return mode !== undefined && GRAPHICS_MODES.includes(mode) ? mode : 'auto';
}

// Pure: { tier, reason } for a mode and the device signals.
/**
 * @param {string} mode
 * @param {{ width?: number, coarsePointer?: boolean, lowFps?: boolean }} [signals]
 * @returns {{ tier: EffectsTier, reason: string }}
 */
export function effectsTier(mode, { width = 1280, coarsePointer = false, lowFps = false } = {}) {
    if (mode === 'full') return { tier: EFFECT_TIERS.full, reason: 'setting' };
    if (mode === 'reduced') return { tier: EFFECT_TIERS.reduced, reason: 'setting' };
    if (width < NARROW_WIDTH) return { tier: EFFECT_TIERS.reduced, reason: 'narrow' };
    if (coarsePointer) return { tier: EFFECT_TIERS.reduced, reason: 'coarse-pointer' };
    if (lowFps) return { tier: EFFECT_TIERS.reduced, reason: 'low-fps' };
    return { tier: EFFECT_TIERS.full, reason: 'auto' };
}

// Surface map edge for a tier and stage width.
/**
 * @param {EffectsTier} tier
 * @param {number} width
 */
export function surfaceTextureSize(tier, width) {
    return width >= WIDE_SURFACE_WIDTH ? tier.surfaceSizeWide : tier.surfaceSize;
}

/** @type {MediaQueryList | null | undefined} */
let coarseQuery;
function coarsePrimaryPointer() {
    if (coarseQuery === undefined) {
        try { coarseQuery = globalThis.matchMedia?.('(pointer: coarse)') ?? null; } catch { coarseQuery = null; }
    }
    return coarseQuery?.matches === true;
}

// Re-resolves quality.tier when the setting, width or the low-FPS latch changed.
// Cheap and allocation-free when nothing changed (called every frame).
/**
 * @param {RenderQuality} quality
 * @param {GraphicsSettings | null | undefined} settings
 * @param {number} width
 */
export function resolveEffectsTier(quality, settings, width) {
    const mode = graphicsMode(settings);
    const narrow = width < NARROW_WIDTH;
    if (mode === quality.tierMode && narrow === quality.tierNarrow && quality.lowFps === quality.tierLowFps) return quality.tier;
    quality.tierMode = mode;
    quality.tierNarrow = narrow;
    quality.tierLowFps = quality.lowFps;
    const { tier, reason } = effectsTier(mode, { width, coarsePointer: coarsePrimaryPointer(), lowFps: quality.lowFps });
    quality.tier = tier;
    quality.tierReason = reason;
    return tier;
}

// ISS-032 guard: false when a mesh would issue a draw with 0 indices / vertices
// (WebGPU warns « Draw with an index count of 0 »). Instanced meshes with
// count 0 are skipped by three itself (no draw), so they pass.
/**
 * @param {{ geometry?: import('three').BufferGeometry, count?: number } | null | undefined} object
 */
export function hasDrawRange(object) {
    const geometry = object?.geometry;
    if (!geometry || object.count === 0) return true;
    const index = geometry.index;
    const items = index ? index.count : geometry.attributes?.position?.count ?? Infinity;
    const start = Math.max(0, geometry.drawRange?.start ?? 0);
    const end = Math.min(items, start + (geometry.drawRange?.count ?? Infinity));
    return end - start > 0;
}

// Reduced effects: lifts the sampled weather visibility to `floor` (living-world
// § 2 "0.5 on mobile") and rescales fx.thin like Weather's fork floor does. Only
// presentation reads visibility / thin (fog, haze, wildlife, ambience).
/**
 * @param {{ visibility: number } | null | undefined} weather
 * @param {{ thin: number, rawVisibility: number } | null | undefined} fx
 * @param {number} floor
 */
export function applyVisibilityFloor(weather, fx, floor) {
    if (!(floor > 0) || !weather || !(weather.visibility < floor)) return false;
    weather.visibility = floor;
    if (fx) fx.thin = fx.rawVisibility < 1 ? Math.min(1, (1 - floor) / (1 - fx.rawVisibility)) : 1;
    return true;
}
