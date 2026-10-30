// @ts-check
// Horizons 3.0 V4 (VfxAgent): pure VFX rules, with no three.js and no DOM.
// runtime/Feedback.js, runtime/StormFx.js and runtime/RiderPose.js read these
// numbers. tests/journey-particles.test.mjs pins them: tier budgets, storm depth
// ordering, the engulf curve, Flow visuals and the trick pose targets.
//
// Depth contract (orthographic camera looking down −z, the rider at z = 1 and opaque):
// - A transparent layer behind the rider (z < RIDER_Z) can never cover it, because the
//   depth test keeps the rider. Such a layer may lean forward past the front.
// - A layer in front of the rider (z ≥ RIDER_Z) must end at least STORM_CLEAR u
//   behind (left of) the storm front. The rider is always right of the front
//   (gap > 0) until caught, so a front layer never covers the rider before the catch.
//   At the catch, the screen overlay engulfs everything anyway.

export const RIDER_Z = 1;
export const STORM_CLEAR = 0.5;

// Per effects tier (RenderQuality.EFFECT_TIERS: `reducedEffects`). Capacities
// are built once at full size, and the tier only lowers live counts.
export const VFX_TIERS = Object.freeze({
    full: Object.freeze({
        name: 'full', burst: 64, ribbon: 40, speedStreaks: 12, flowStreaks: 18, stormStreaks: 24,
        stormLayerStart: 0, stormDetail: 1, chasmRate: 5, stormLiftRate: 6, chromatic: true
    }),
    reduced: Object.freeze({
        name: 'reduced', burst: 32, ribbon: 24, speedStreaks: 8, flowStreaks: 10, stormStreaks: 12,
        stormLayerStart: 1, stormDetail: 0, chasmRate: 2, stormLiftRate: 2.5, chromatic: false
    })
});
export const VFX_CAPACITY = Object.freeze({ burst: 64, ribbon: 40, speedStreaks: 18, stormStreaks: 24 });

/** @param {{ reducedEffects?: boolean } | null | undefined} effectsTier */
export function vfxTier(effectsTier) {
    return effectsTier?.reducedEffects ? VFX_TIERS.reduced : VFX_TIERS.full;
}

// --- Storm wall -------------------------------------------------------------
// Layers are listed back to front: one merged mesh draws them in this order.
// All x values are relative to storm.x, and y is relative to the ground at the front.
//   front   x of the soft leading edge at the ground (v = 0)
//   lean    extra forward reach of the edge at the layer's top (shelf-cloud lean)
//   wobble  maximum noise displacement of the edge; soft = half-width of the fade
//   kind    0 billowing wall, 1 low ground band (lifted sand hugging the dunes)
//   shade   brightness factor; scroll = noise drift speed; seed decorrelates layers
export const STORM_LAYERS = Object.freeze([
    Object.freeze({ name: 'far', kind: 0, z: -9, x0: -72, y0: -6, y1: 30, front: -1, lean: 5, wobble: 1.6, soft: 1.8, shade: 0.7, scroll: 0.35, seed: 0.13 }),
    Object.freeze({ name: 'body', kind: 0, z: -2.2, x0: -60, y0: -9, y1: 22, front: 0, lean: 1.8, wobble: 1.6, soft: 1.2, shade: 0.9, scroll: 0.6, seed: 0.51 }),
    Object.freeze({ name: 'ground', kind: 1, z: -0.4, x0: -26, y0: -2.4, y1: 2.6, front: 5, lean: 0, wobble: 0.4, soft: 1.5, shade: 1.05, scroll: 1.6, seed: 0.77 }),
    Object.freeze({ name: 'veil', kind: 0, z: 2.6, x0: -52, y0: -16, y1: 16, front: -4.2, lean: 0.6, wobble: 0.8, soft: 1.1, shade: 0.78, scroll: 0.9, seed: 0.29 })
]);

/**
 * @typedef {object} StormLayerShape
 * @property {string} name
 * @property {number} z
 * @property {number} front
 * @property {number} lean
 * @property {number} wobble
 * @property {number} soft
 */

// Rightmost x (relative to the front) where a layer can still have density.
// The quad ends exactly there.
/** @param {StormLayerShape} layer */
export function stormLayerExtent(layer) {
    return layer.front + layer.lean + layer.wobble + layer.soft;
}

// Pure depth-ordering check. Returns the names of the layers that could cover a
// rider standing right of the front: an empty array means the layers are safe.
/**
 * @param {readonly StormLayerShape[]} [layers]
 * @param {number} [riderZ]
 * @param {number} [clear]
 */
export function stormLayerViolations(layers = STORM_LAYERS, riderZ = RIDER_Z, clear = STORM_CLEAR) {
    /** @type {string[]} */
    const bad = [];
    for (const layer of layers) {
        if (layer.z >= riderZ - 0.05 && stormLayerExtent(layer) > -clear) bad.push(layer.name);
    }
    for (let i = 1; i < layers.length; i++) if (layers[i].z < layers[i - 1].z) bad.push(`order:${layers[i].name}`);
    return bad;
}

// Storm dust streaks, the flying instances, stay behind the rider.
export const STORM_STREAK_Z = Object.freeze({ min: -1.4, max: 0.5 });

/** @param {number} value */
const clamp01 = value => (value > 0 ? (value < 1 ? value : 1) : 0);
/**
 * @param {number} a
 * @param {number} b
 * @param {number} value
 */
const smoothstep = (a, b, value) => {
    const t = clamp01((value - a) / (b - a));
    return t * t * (3 - 2 * t);
};

// Edge-of-screen darkening (0..1) as the front closes in. It starts past the first
// warning (danger 0.5, gap 60 u, which is also the run-start gap, so there is no
// overlay draw at the start), long before the wall is on screen, and is
// stronger in the last-chance window.
export const VIGNETTE_FROM = 0.5;
/**
 * @param {number} danger
 * @param {boolean} [lastChance]
 */
export function stormVignette(danger, lastChance = false) {
    if (!(danger > VIGNETTE_FROM)) return 0;
    return Math.min(0.72, smoothstep(VIGNETTE_FROM, 1, danger) * 0.55 + (lastChance ? 0.14 : 0));
}

// Last-chance pulse (0..1) at 1.2 Hz, under the 3 Hz flash rule
// (presentation.md §3.3). Reduced motion gives a steady 0.5 instead.
export const STORM_PULSE_HZ = 1.2;
/**
 * @param {number} time
 * @param {boolean} lastChance
 * @param {boolean} [reducedMotion]
 */
export function stormPulse(time, lastChance, reducedMotion = false) {
    if (!lastChance) return 0;
    if (reducedMotion) return 0.5;
    return 0.5 + 0.5 * Math.sin(time * Math.PI * 2 * STORM_PULSE_HZ);
}

// Live storm streaks for a tier capacity (none at or below the run-start danger 0.5).
/**
 * @param {number} capacity
 * @param {number} danger
 */
export function stormStreakCount(capacity, danger) {
    return Math.round(capacity * smoothstep(VIGNETTE_FROM, 0.95, danger));
}

// --- V6 (ISS-036): storm presence in narrow frames ------------------------------
// Danger the storm *visuals and framing* use (0..1). No storm (Voyage / Zen), and
// the grace period while the front only forms (Storm.js `active === false`, set by
// GameplayAgent), read as 0. A catch reads as 1.
/** @param {{ enabled?: boolean, caught?: boolean, active?: boolean, danger?: number } | null | undefined} storm */
export function stormDanger(storm) {
    if (!storm?.enabled) return 0;
    if (storm.caught) return 1;
    if (storm.active === false) return 0;
    const danger = storm.danger ?? 0;
    return danger > 0 ? (danger < 1 ? danger : 1) : 0;
}

// Left-edge sand plume. A portrait view is ~11 u wide, and the wall itself sits
// 12 u behind the rider at last chance, so the true front can never be in frame
// before the last second. The plume is screen-anchored: two extra quads of the
// storm body mesh (same material, same draw), whose leading edge reaches in from
// the left edge as the danger rises, so the threat reads before the wall shows.
//   back   z backZ (behind the rider: the depth test keeps the rider on top). Its
//          density-0.5 contour stays ≥ backClear u left of the rider; its noisy
//          fringe may pass behind it (depth-safe, like the far / body lean).
//   front  z frontZ (in front of the dunes and the rider): a low band of lifted
//          sand. Its whole quad ends ≥ frontClear u left of the rider, so it can
//          never cover the rider before the catch (the V4 depth contract).
// `reach` is a fraction of the view width (danger `from` → `full`, eased out so
// danger 0.6 already shows), scaled per layout (desktop also sees the real wall).
export const STORM_PLUME = Object.freeze({
    from: 0.5, full: 0.95, fade: 0.08,
    reach: Object.freeze([0.06, 0.3]),
    scale: Object.freeze({ desktop: 0.75, compact: 0.85, portrait: 1 }),
    wobble: Object.freeze([0.1, 1.2, 3.2]),   // × view width, clamped to [min, max] u
    soft: Object.freeze([0.07, 0.8, 2.2]),
    lean: 0.08,                               // extra reach at the top of the view (× width)
    freq: 2.2,                                // noise frequency × the wall's (finer tendrils)
    backZ: -1.6, backClear: 0.9,
    frontZ: 2.4, frontClear: 1.7, frontFrom: 0.6, frontTo: 0.8, frontReach: 0.6, frontWobble: 0.6, frontSoft: 0.9,
    frontHeight: 2.6
});

/**
 * @typedef {object} StormPlumeFront
 * @property {number} strength
 * @property {number} edge
 * @property {number} extent
 * @property {number} wobble
 * @property {number} soft
 */

/**
 * @typedef {object} StormPlume
 * @property {number} strength
 * @property {number} edge
 * @property {number} extent
 * @property {number} wobble
 * @property {number} soft
 * @property {number} lean
 * @property {StormPlumeFront} front
 */

// Plume geometry for this frame, in u from the view's left edge. `riderOffset` is
// the rider x minus the left edge. Writes { strength, edge, extent, wobble, soft,
// lean, front: { strength, edge, extent, wobble, soft } } (extent = the quad's
// right end). Pure and allocation-free.
/**
 * @param {number} danger
 * @param {string} layout
 * @param {number} viewWidth
 * @param {number} riderOffset
 * @param {StormPlume} [out]
 * @returns {StormPlume}
 */
export function stormPlume(danger, layout, viewWidth, riderOffset, out = { strength: 0, edge: 0, extent: 0, wobble: 0, soft: 0, lean: 0, front: { strength: 0, edge: 0, extent: 0, wobble: 0, soft: 0 } }) {
    const p = STORM_PLUME, w = Math.max(1, viewWidth);
    const t = clamp01((danger - p.from) / (p.full - p.from));
    const ease = 1 - (1 - t) * (1 - t);
    const reach = w * (/** @type {Readonly<Record<string, number | undefined>>} */ (p.scale)[layout] ?? p.scale.desktop) * (p.reach[0] + (p.reach[1] - p.reach[0]) * ease);
    out.wobble = Math.min(p.wobble[2], Math.max(p.wobble[1], w * p.wobble[0]));
    out.soft = Math.min(p.soft[2], Math.max(p.soft[1], w * p.soft[0]));
    out.lean = w * p.lean * ease;
    out.edge = Math.min(reach, riderOffset - p.backClear);
    out.extent = out.edge + out.lean + out.wobble + out.soft;
    out.strength = danger > p.from && out.edge > -out.soft ? smoothstep(p.from, p.from + p.fade, danger) : 0;
    const front = out.front ?? (out.front = { strength: 0, edge: 0, extent: 0, wobble: 0, soft: 0 });
    front.wobble = p.frontWobble;
    front.soft = p.frontSoft;
    front.edge = Math.min(reach * p.frontReach, riderOffset - p.frontClear - front.wobble - front.soft);
    front.extent = front.edge + front.wobble + front.soft;
    front.strength = front.edge > -front.soft ? smoothstep(p.frontFrom, p.frontTo, danger) : 0;
    return out;
}

// Screen x (fraction of the view width) where the edge vignette must be fully
// clear before the catch: 1.2 u left of the rider, minus the overlay's ±0.055
// edge wobble, within [0.1, 0.46] (0.46 is the V4 reach).
/**
 * @param {number} riderFraction
 * @param {number} viewWidth
 */
export function stormVignetteReach(riderFraction, viewWidth) {
    return Math.min(0.46, Math.max(0.1, riderFraction - 1.2 / Math.max(1, viewWidth) - 0.055));
}

// Dust streaks that overtake the rider (behind it in depth) from danger 0.6: the
// storm is felt passing you. None under reduced motion.
export const STORM_OVERTAKE = Object.freeze({ from: 0.6, to: 0.85, share: 0.4, ahead: 0.35 });
/**
 * @param {number} streakCount
 * @param {number} danger
 * @param {boolean} [reducedMotion]
 */
export function stormOvertakeCount(streakCount, danger, reducedMotion = false) {
    if (reducedMotion) return 0;
    return Math.round(streakCount * STORM_OVERTAKE.share * smoothstep(STORM_OVERTAKE.from, STORM_OVERTAKE.to, danger));
}

// Catch: the screen fills with sand over ENGULF_TIME s before the results.
// Render.js waits on state.stormHold, which is set to this value on storm:caught.
export const ENGULF_TIME = 0.8;
export const ENGULF_REST = 0.55;   // veil kept behind the results card
/** @param {number} t */
export function engulfAmount(t) {
    const k = clamp01(t / ENGULF_TIME);
    return k * k * (3 - 2 * k);
}

// --- Speed streaks and Flow ---------------------------------------------------
// Live speed streaks. rush = (speed − 10) / 18 as before V4, plus the Flow boost.
// Reduced motion halves the density (presentation.md §3.3).
/**
 * @param {number} speed
 * @param {number} capacity
 * @param {number} [flowBoost]
 * @param {boolean} [reducedMotion]
 */
export function speedStreakCount(speed, capacity, flowBoost = 0, reducedMotion = false) {
    const rush = Math.max(0, (speed - 10) / 18);
    const amount = Math.min(1, rush + Math.max(0, flowBoost)) * (reducedMotion ? 0.5 : 1);
    return amount > 0.05 ? Math.min(capacity, Math.ceil(amount * capacity)) : 0;
}

// Flow visuals for level 1..3 at strength 0..1 (eased on/off by Feedback), written into `out`.
export const FLOW_WARM = Object.freeze({ r: 1.25, g: 0.78, b: 0.36 });
/**
 * @typedef {object} FlowVisual
 * @property {number} ribbon
 * @property {number} width
 * @property {number} aura
 * @property {number} streakBoost
 * @property {number} trailWarm
 */
/**
 * @param {number} level
 * @param {number} strength
 * @param {FlowVisual} [out]
 * @returns {FlowVisual}
 */
export function flowVisual(level, strength, out = { ribbon: 0, width: 0, aura: 0, streakBoost: 0, trailWarm: 0 }) {
    const l = Math.max(1, Math.min(3, Math.round(level) || 1)) - 1;
    const s = clamp01(strength);
    out.ribbon = (0.3 + 0.1 * l) * s;          // ribbon opacity (additive)
    out.width = 0.24 + 0.07 * l;               // half-width at the head (u)
    out.aura = (0.16 + 0.07 * l) * s;          // warm glow behind the rider
    out.streakBoost = (0.2 + 0.12 * l) * s;    // extra speed-streak density
    out.trailWarm = 0.85 * s;                  // trail fleck colour → warm
    return out;
}

// --- Trick poses (RiderPose → Rider.userData.setTrick) --------------------------
// input: { grounded, wing, pressed, spinDir, wipeout, grab (pose weight 0..1),
//          grabTotal, grabBase }. Writes { tuck, layout, stretch } targets 0..1.
//   Salto (front, spinDir −1)      compact tuck
//   Salto arrière (back, +1)       open layout, arms spread
//   Saisie tendue (long grab)      stretched grab, legs and free arm extended
//   flip + grab in one air         tucked grab (spinDir locked in this air)
/**
 * @typedef {object} TrickPoseInput
 * @property {boolean} grounded
 * @property {boolean} wing
 * @property {boolean} pressed
 * @property {number} spinDir
 * @property {number} wipeout
 * @property {number} grab
 * @property {number} grabTotal
 * @property {number} grabBase
 */
/**
 * @typedef {object} TrickPoseTargets
 * @property {number} tuck
 * @property {number} layout
 * @property {number} stretch
 */
/**
 * @param {TrickPoseInput} input
 * @param {TrickPoseTargets} [out]
 * @returns {TrickPoseTargets}
 */
export function trickPoseTargets(input, out = { tuck: 0, layout: 0, stretch: 0 }) {
    out.tuck = 0;
    out.layout = 0;
    out.stretch = 0;
    if (input.grounded || input.wing || input.wipeout > 0) return out;
    const spinning = input.pressed && input.spinDir !== 0;
    if (spinning && input.spinDir < 0) out.tuck = 1;
    if (spinning && input.spinDir > 0) out.layout = 1;
    if (input.grab > 0) {
        if (input.grabTotal > input.grabBase + 0.01) out.stretch = 1;
        else if (input.spinDir !== 0) out.tuck = Math.max(out.tuck, 0.65);
        out.layout = 0;
    }
    return out;
}
export const TRICK_EASE_IN = 14, TRICK_EASE_OUT = 8;   // 1/s

// One eased step toward a target (no allocation).
/**
 * @param {number} value
 * @param {number} target
 * @param {number} delta
 * @param {number} [rateIn]
 * @param {number} [rateOut]
 */
export function easeToward(value, target, delta, rateIn = TRICK_EASE_IN, rateOut = TRICK_EASE_OUT) {
    const rate = target > value ? rateIn : rateOut;
    return value + (target - value) * Math.min(1, delta * rate);
}
