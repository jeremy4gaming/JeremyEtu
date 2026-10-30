// @ts-check
// Orthographic side-view framing: spawn snap, level preview pose and the
// velocity-led damped follow (per rendered frame).
//
// Play-frame contract (H2-007, research/presentation.md §3.6): the camera keeps
// the rider inside a band per layout class and the HUD (CSS in Journey.css,
// same breakpoints) only uses the zones outside that band. `layoutClass` and
// the media queries in Journey.css must stay in sync.
//
// Horizons 3.0 Flow V4 (CameraAgent) — dynamic orthographic framing:
//  - view height (world units shown top to bottom) = max(look-ahead need,
//    big-air need) × Flow / storm feel, inside [base, max] per layout
//    (VIEW_HEIGHTS). The speed feeding it is slow-filtered with a backlash
//    (hysteresis) so bumps never make the frame breathe; airborne the frame
//    only ever zooms out (fast), it zooms back in slowly once grounded.
//  - look-ahead: the rider eases left in its band with speed and the view
//    widens until LOOK_AHEAD_SECONDS of route are on screen (as far as the
//    zoom bounds allow; `frame.hazard` telegraphs the rest for the HUD).
//  - big airs: a ballistic prediction (the runtime's own airGravity, Track
//    heights, chasms, decks) keeps the rider and the ground toward the landing
//    in frame; the descent leads the follow so the landing zone never lags.
//  - Libre storm: danger backs the framing off to reveal the wall at the left
//    edge; last chance adds a zoom punch + a subtle shake; the catch holds the
//    camera for the engulf. Landing kicks on big airs; chasm respawns ease.
//    Reduced motion: no shake / punch / kick, respawns and menus cut.
// The zoom is camera.zoom = frustum height (Render.resize) / view height, so
// every consumer that divides the frustum by camera.zoom (culling, weather,
// wildlife, storm wall, photo mode) keeps working; Environment refits the sky
// plane to the zoomed frustum every frame (no edge at any zoom).
import * as THREE from 'three/webgpu';
import { ACT_LENGTH, SKYWAY_START, SPEED_CAP, forkAt, gapAt, actLayout, skywayHeight, skywayProfileHeight, airGravity,
    nextTravelSpeed, travelProfile, landingRoute } from '../WorldSequence.js';
import { prefersReducedMotion } from './Settings.js';
import { course, terrainHeight } from './Track.js';
import { GRAB_TAP } from '../Features.js';
import { stormDanger } from '../VfxRules.js';

/**
 * @typedef {import('./State.js').JourneyState} JourneyState
 * @typedef {'desktop' | 'compact' | 'portrait'} LayoutClass
 * @typedef {{ x: number, y: number }} Vec2
 * @typedef {{ x: number, y: number, band: readonly number[], viewHeight: number, forkX: number }} FrameProfile
 * @typedef {{ base: number, max: number, scale?: number }} ViewBounds
 * @typedef {{ x: number, y: number, lift: number, cover: number }} MenuProfile
 * @typedef {{ from: number, to: number, shift: number, zoom: number, margin: number, rate: number }} StormFrame
 * @typedef {{ valid: boolean, x: number, y: number, t: number, ground: number }} Landing
 * @typedef {{ x: number, kind: string | null, distance: number }} HazardAhead
 * @typedef {HazardAhead & { seconds: number, inView: boolean, cue: boolean, cueX: number, cueKind: string | null, cueSeconds: number }} HazardCue
 * @typedef {{ x: number, y: number, vy: number, speed: number, hold: number, t: number, g: number, prevX: number, prevY: number }} AirSim
 * @typedef {Parameters<typeof forkAt>[0]} CourseSource
 * @typedef {{ x: number, y: number, zoom: number }} PhotoView
 * @typedef {{ active: boolean, view?: PhotoView, snap?: boolean }} PhotoState
 * @typedef {JourneyState & { photo: PhotoState | null, chasmFalls?: number, diving?: boolean }} CameraState
 * @typedef {{ minZoom: number, maxZoom: number, left: number, right: number, bottom: number, top: number }} PhotoLimits
 * @typedef {{ width: number, height: number }} Frustum
 *
 * @typedef {object} CameraFrame
 * @property {LayoutClass} layout
 * @property {number} zoom
 * @property {number} look
 * @property {string} mode
 * @property {number} menuTime
 * @property {Vec2} drift
 * @property {{ x: number, y: number, pxPerUnit: number }} riderScreen
 * @property {number} viewHeight
 * @property {number} targetHeight
 * @property {number} speed
 * @property {number} speedHold
 * @property {number} flow
 * @property {number} storm
 * @property {number} shake
 * @property {number} punch
 * @property {boolean} lastChance
 * @property {number} kick
 * @property {number} kickV
 * @property {number} offX
 * @property {number} offY
 * @property {number} time
 * @property {Vec2} shakeOut
 * @property {boolean} wasGrounded
 * @property {number} airVy
 * @property {number} airTime
 * @property {number} lastX
 * @property {number} falls
 * @property {number} respawnT
 * @property {number} respawnFromX
 * @property {number} respawnFromY
 * @property {number} caughtTime
 * @property {ViewBounds} bounds
 * @property {Landing} landing
 * @property {HazardCue} hazard
 * @property {HazardAhead} hazardBeyond
 */

/** @param {CameraState} state */
function cameraOf(state) {
    const camera = state.camera;
    if (!camera) throw new TypeError('Journey camera is not created');
    return camera;
}

/** @param {CameraState} state */
function stageOf(state) {
    const stage = state.stage;
    if (!stage) throw new TypeError('Journey stage is not mounted');
    return stage;
}

// Camera sits at z 32 looking at (x, y - 1.4, -8); the rider is drawn at z 1.
const CAMERA_Z = 32;
const RIDER_Z = 1;
const PITCH = Math.atan2(1.4, CAMERA_Z + 8);
const PITCH_COS = Math.cos(PITCH);
// Screen-space offset (world units, up positive) produced by the pitch for z = RIDER_Z.
const PITCH_SHIFT = (CAMERA_Z - RIDER_Z) * Math.sin(PITCH);
// Moving-target damping (1 - e^(-3.2 t)) trails a target moving at v by ≈ v / 3.2.
const FOLLOW_RATE = 3.2;
// Horizons 3.0 Flow V1 (PhysicsAgent): the speed lean grows up to the Flow cap
// (40 u/s), and a rider high above the ground is framed higher in its band so
// more of the landing shows. V4: the lean is a rider x-fraction shift (same
// size), never past the band's left edge.
export const SPEED_LEAN_MAX = 0.07;         // fraction of the view width at the cap
export const AIR_FRAME_CLEARANCE = Object.freeze([4, 12]);   // u above the ground: ease in → full
const AIR_FRAME_TOP = 0.06;                 // full air framing: band top − this (inside the hard clamp)

// Rider target as fractions of the viewport (x from left, y from top), the band
// [xMin, xMax, yMin, yMax] the rider must stay in, and the base view height
// (world units; 0 = Render.js's frustum). Portrait shows 17.25 u instead of
// Render.js's 15 u at rest. Portrait also leans further ahead near each fork
// so the upper-route ramp enters the frame before the decision (ISS-023).
/** @type {Readonly<Record<LayoutClass, FrameProfile>>} */
export const FRAME_PROFILES = Object.freeze({
    desktop: Object.freeze({ x: 0.34, y: 0.64, band: Object.freeze([0.25, 0.45, 0.55, 0.75]), viewHeight: 0, forkX: 0.34 }),
    compact: Object.freeze({ x: 0.36, y: 0.66, band: Object.freeze([0.30, 0.45, 0.58, 0.78]), viewHeight: 0, forkX: 0.36 }),
    portrait: Object.freeze({ x: 0.27, y: 0.64, band: Object.freeze([0.20, 0.45, 0.55, 0.78]), viewHeight: 17.25, forkX: 0.2 })
});

// ---------------------------------------------------------------- V4 constants
// View height bounds per layout (world units). base 0 = the frustum height
// (Render.js: 15 under 700 px wide, else 18); max 0 = base × scale.
// Readability floor: never under MIN_PX_PER_UNIT CSS px per world unit (the
// rider is ≈ 1.7 u tall): desktop 720 px / 26 u ≈ 28 px/u, portrait 844 px /
// 23 u ≈ 37 px/u, a 390 px tall landscape phone stops at 21.7 u (18 px/u).
export const MIN_PX_PER_UNIT = 18;
/** @type {Readonly<Record<LayoutClass, ViewBounds>>} */
export const VIEW_HEIGHTS = Object.freeze({
    desktop: Object.freeze({ base: 18, max: 26 }),
    compact: Object.freeze({ base: 0, max: 0, scale: 1.4 }),
    portrait: Object.freeze({ base: 17.25, max: 23 })
});
// Flow / storm / punch, and the ground of a big air (transient, ≤ a few s), may
// push the view this far past max (desktop 29.9 u, portrait 26.5 u).
export const VIEW_OVERSHOOT = 1.15;
// V6 (ISS-043): the big-air need alone may go further, to max × AIR_OVERSHOOT,
// down to a transient floor of AIR_MIN_PX_PER_UNIT (only while airborne, only
// what the air needs). V6 Flow-speed airs outgrew the V4 caps: a 4.5 s air at
// 37 u/s is 21.9 u above its landing 1 s before touchdown, and 17.6 u 0.75 s
// before. With the rider kept ≥ AIR_TOP_HARD under the top HUD row and the
// ground ≤ AIR_GROUND_HARD, that needs 21.9 / 0.67 ≈ 32.7 u of view on desktop
// (the cap was 26 × 1.15 = 29.9 u) and 26.2 u on a 390 px tall phone (the cap
// was 24.9 u). New caps: desktop 33.8 u (21 px/u), 844×390 26.9 u (14.5 px/u:
// the rider is still 6.3 % of the screen height, more than desktop's 5 % at its
// widest), portrait unchanged (29.9 u is already max × AIR_OVERSHOOT).
export const AIR_OVERSHOOT = 1.3;
export const AIR_MIN_PX_PER_UNIT = 14.5;
/** @param {{ max: number }} bounds @param {number} [stageHeight] */
export function airViewCap(bounds, stageHeight = Infinity) {
    return Math.max(bounds.max * VIEW_OVERSHOOT, Math.min(bounds.max * AIR_OVERSHOOT, stageHeight / AIR_MIN_PX_PER_UNIT));
}
// Route visible ahead of the rider (seconds at the look speed) + a margin (u).
export const LOOK_AHEAD_SECONDS = 1.2;
const LOOK_MARGIN = 1;
// Speed filter: first-order low-pass (rise / fall rates, 1/s) then a backlash
// of ± SPEED_HYSTERESIS u/s: speed wobbles inside it never move the frame.
export const SPEED_FILTER = Object.freeze({ rise: 2, fall: 0.6, hysteresis: 1.5 });
// View-height easing (1/s): out on speed, out in the air (fast, 3–4 s airs
// need the ground in frame), back in once grounded (slow: no breathing).
// Airborne the frame never zooms in.
export const ZOOM_RATES = Object.freeze({ out: 0.8, air: 3, in: 0.45 });
// Big airs: the rider is framed no higher than AIR_TOP from the top (under the
// top HUD row; hard limit AIR_TOP_HARD when the landing guard needs it), the
// ground toward the landing above AIR_GROUND (soft target) and, on the final
// approach (LANDING_GUARD s), never under AIR_GROUND_HARD.
export const AIR_TOP = 0.36;
export const AIR_TOP_HARD = 0.3;
export const AIR_GROUND = 0.9;
export const AIR_GROUND_HARD = 0.97;
const LANDING_GUARD = 1.5;
// Ballistic prediction: the runtime's fixed step (Render.js FIXED_STEP), ≤ 7 s of
// air (V6 Flow-speed airs off the skyway reach 5.6 s).
const LAND_DT = 1 / 120, LAND_STEPS = 840;
// V6 « plongée » (Simulation.js DIVE_GRAVITY, pinned equal by journey-camera):
// an air press held past a grab tap within DIVE_WINDOW s of touchdown falls faster.
export const DIVE_GRAVITY = 1.5;
const RIDER_FOOT = 0.45;
const GROUND_SAMPLES = 8;
// Flow mode: a slight FOV-like pull-back (× view height), eased.
export const FLOW_ZOOM = 0.06;
const FLOW_RATE = 1.2;
// Libre storm: from danger .55 to .95 the framing backs off (rider x fraction
// +≤ STORM_SHIFT, toward revealing storm.x at the left edge) and pulls back
// (× 1 + STORM_ZOOM). Last chance: a zoom punch (× 1 + STORM_PUNCH, decaying)
// and a shake of ≤ SHAKE_AMP u (at 18 u view height). Caught: hold STORM_HOLD s.
export const STORM_FRAME = Object.freeze({ from: 0.55, to: 0.95, shift: 0.1, zoom: 0.05, margin: 1.5, rate: 1.5 });
// V6 (ISS-036): a portrait view is ~11 u wide, so the wall (12 u behind at last
// chance) cannot be revealed by the desktop back-off. Portrait starts earlier,
// shifts the rider further right (≤ band right − .03) in proportion to the
// danger and pulls back more, so StormFx's left-edge plume has room between the
// edge and the rider. Look-ahead cost at danger .9: ≈ 8.4 → ≥ 7 u of route ahead
// (the wider view pays most of it back; the hazard cue covers the rest).
export const STORM_FRAME_PORTRAIT = Object.freeze({ ...STORM_FRAME, from: 0.5, to: 0.92, shift: 0.18, zoom: 0.1 });
/** @param {string} layout @returns {StormFrame} */
export function stormFrameFor(layout) {
    return layout === 'portrait' ? STORM_FRAME_PORTRAIT : STORM_FRAME;
}
export const STORM_PUNCH = 0.05;
const PUNCH_DECAY = 4;
export const SHAKE_AMP = 0.09;
const SHAKE_RATE = 4;
export const STORM_HOLD = 1.3;
const CAUGHT_MENU_RATE = 0.7;
// Landing kick: critically damped spring (ω, 1/s), impulse (u/s at 18 u view
// height) scaled by the fall speed / air time of the landing. Peak ≈ 0.34 u.
const KICK_OMEGA = 12;
export const KICK_SPEED = 11;
// Respawn / teleport (chasm fall: ~12 u forward): a fast ease instead of a cut.
export const RESPAWN_SECONDS = 0.5;
const TELEPORT_MIN = 4;

// Menu camera modes (R2, presentation.md §5.3). The mode is derived, never
// pushed through interop: during a run the camera always follows; otherwise
// Razor's `data-screen` on `.journey` (the stage's parent) selects the pose.
//   title   : title / mode select / missions / collection. The rider (idle: the
//             simulation does not step, so nothing scores) is composed in the
//             area the menu sheet leaves free, with a slow cinematic drift.
//   results : after a run: same composition, lifted toward the sky, no drift.
// x/y are rider fractions of the viewport; lift = extra sky (world units);
// cover = fraction of the width hidden by the menu sheet on the left (Journey.css
// `.journey-sheet`). World chunks start at x = 0 (nothing is built before), so
// near the spawn the camera never shows x < 0 in the uncovered area: the rider
// then sits further left, just clear of the sheet.
/** @type {Readonly<Record<LayoutClass, MenuProfile>>} */
export const MENU_PROFILES = Object.freeze({
    desktop: Object.freeze({ x: 0.64, y: 0.6, lift: 0.5, cover: 0.4 }),
    compact: Object.freeze({ x: 0.7, y: 0.58, lift: 0.4, cover: 0.5 }),
    // Portrait menus are a bottom sheet (≤ 62 % of the height): rider in the top part.
    portrait: Object.freeze({ x: 0.5, y: 0.34, lift: 0.3, cover: 0 })
});
// Drift: two slow, incommensurate sines (≥ 10 s periods, presentation.md §5.3),
// amplitudes in world units. Off with reduced motion (static pose).
export const TITLE_DRIFT = Object.freeze({ ax: 0.85, periodX: 29, ay: 0.16, periodY: 13 });
const RESULTS_LIFT = 1.4;
const MENU_RATE = 1.4;       // slower blend than the follow (≈ 1.6 s to settle)
const MENU_SCREENS = new Set(['title', 'modes', 'missions', 'collection', 'premise']);
// Voyage ending (after chapter V): the results composition, lifted to the sky.
const RESULT_SCREENS = new Set(['results', 'ending']);

// 'photo' | 'follow' | 'title' | 'results' for this frame (allocation-free).
/** @param {CameraState} state @returns {'photo' | 'follow' | 'title' | 'results'} */
export function cameraMode(state) {
    if (state.photo?.active && state.photo.view) return 'photo';
    if (state.playing) return 'follow';
    const screen = state.stage?.parentElement?.dataset?.screen;
    if (screen !== undefined && RESULT_SCREENS.has(screen)) return 'results';
    if (screen !== undefined && MENU_SCREENS.has(screen)) return 'title';
    return state.finished ? 'results' : 'title';
}

// Drift offset (world units) at time t (seconds); pure, for tests and tuning.
/** @param {number} t @param {Vec2} [out] */
export function titleDrift(t, out = { x: 0, y: 0 }) {
    out.x = TITLE_DRIFT.ax * Math.sin((2 * Math.PI * t) / TITLE_DRIFT.periodX);
    out.y = TITLE_DRIFT.ay * Math.sin((2 * Math.PI * t) / TITLE_DRIFT.periodY + 1.3);
    return out;
}

// Same thresholds as Journey.css: desktop ≥1024×600; portrait <700 wide and
// aspect < 0.85; everything else (landscape phones, tablets) is compact.
/** @param {number} width @param {number} height @returns {LayoutClass} */
export function layoutClass(width, height) {
    if (width >= 1024 && height >= 600) return 'desktop';
    if (width < 700 && width / Math.max(height, 1) < 0.85) return 'portrait';
    return 'compact';
}

// Render.js frustum height at zoom 1 (world units) for a stage width.
/** @param {number} width */
export function frustumViewHeight(width) {
    return width < 700 ? 15 : 18;
}

export function createCamera() {
    const camera = new THREE.OrthographicCamera(-12, 12, 8, -8, 0.1, 180);
    camera.position.set(8, 7, 32);
    camera.lookAt(8, 4, -8);
    return camera;
}

// 0 away from forks, 1 while the upper-route ramp is the next decision
// (from 30 u before the fork until the ramp has been committed to).
// Flow V2: with a course (level / sequence) the act's own fork is used — forks
// move per act and some acts have none (0); without one, the historical 62.
/** @param {number} x @param {CourseSource} [source] */
export function forkLook(x, source = null) {
    let relative;
    if (source) {
        const fork = forkAt(source, x);
        if (!fork) return 0;
        relative = x - fork.start;
    } else {
        relative = ((x % ACT_LENGTH) + ACT_LENGTH) % ACT_LENGTH - SKYWAY_START;
    }
    const rise = THREE.MathUtils.smoothstep(relative, -36, -24);
    const fall = 1 - THREE.MathUtils.smoothstep(relative, 6, 18);
    return Math.min(rise, fall);
}

/** @param {CameraState} state @returns {CameraFrame} */
function frameState(state) {
    if (!state.cameraFrame) {
        /** @type {CameraFrame} */
        const created = { layout: 'desktop', zoom: 1, look: 0, mode: 'title', menuTime: 0, drift: { x: 0, y: 0 },
            riderScreen: { x: 0, y: 0, pxPerUnit: 0 },
            // V4 (read-only outside Camera.js): current / target view height (u),
            // filtered speed and its hysteresis hold, eased Flow / storm blends,
            // last-chance shake envelope, zoom punch, landing-kick spring, the
            // damped pose without shake/kick (base) and those offsets, respawn
            // progress (1 = idle; VFX may fade on it), seconds held after a catch,
            // the ballistic landing prediction and the next hazard telegraph.
            viewHeight: 0, targetHeight: 0, speed: 0, speedHold: 0, flow: 0, storm: 0, shake: 0, punch: 0,
            lastChance: false, kick: 0, kickV: 0, offX: 0, offY: 0, time: 0, shakeOut: { x: 0, y: 0 },
            wasGrounded: true, airVy: 0, airTime: 0, lastX: NaN, falls: 0,
            respawnT: 1, respawnFromX: 0, respawnFromY: 0, caughtTime: 0,
            bounds: { base: 18, max: 26 },
            landing: { valid: false, x: 0, y: 0, t: 0, ground: 0 },
            hazard: { x: Infinity, kind: null, distance: Infinity, seconds: Infinity, inView: false,
                cue: false, cueX: Infinity, cueKind: null, cueSeconds: Infinity },
            hazardBeyond: { x: Infinity, kind: null, distance: Infinity } };
        state.cameraFrame = created;
    }
    return /** @type {CameraFrame} */ (state.cameraFrame);
}

// Horizontal lead (world units) that puts the rider at the profile x fraction.
/** @param {CameraState} state @param {FrameProfile} [profile] @param {number} [look] */
export function cameraLead(state, profile = FRAME_PROFILES.desktop, look = 0) {
    const width = (cameraOf(state).right - cameraOf(state).left) / (cameraOf(state).zoom || 1);
    const fraction = THREE.MathUtils.lerp(profile.x, profile.forkX, look);
    return (0.5 - fraction) * width;
}

// Camera y that puts a rider at world height `y` at `fraction` of the viewport
// height from the top (accounts for the pitch and the orthographic zoom).
/** @param {CameraState} state @param {number} y @param {number} fraction */
export function cameraYFor(state, y, fraction) {
    const height = (cameraOf(state).top - cameraOf(state).bottom) / (cameraOf(state).zoom || 1);
    return y + (PITCH_SHIFT - (0.5 - fraction) * height) / PITCH_COS;
}

// Viewport fraction from the top of world height `y` for the current pose
// (inverse of cameraYFor; > 1 is under the bottom edge). Pure.
/** @param {CameraState} state @param {number} y */
export function screenFractionY(state, y) {
    const height = (cameraOf(state).top - cameraOf(state).bottom) / (cameraOf(state).zoom || 1);
    return 0.5 - ((y - cameraOf(state).position.y) * PITCH_COS + PITCH_SHIFT) / height;
}

// Keeps the classic [1, 14] clamp, relaxed only as far as needed to keep the
// rider inside its vertical band (low arches routes, high canyon skyways).
/** @param {CameraState} state @param {number} y @param {number} target @param {readonly number[]} band */
function clampCameraY(state, y, target, band) {
    const low = Math.min(1, cameraYFor(state, y, band[3] - 0.02));
    const high = Math.max(14, cameraYFor(state, y, band[2] + 0.02));
    return THREE.MathUtils.clamp(target, low, high);
}

// ---------------------------------------------------------------- V4 pure framing math
// { base, max } view heights (u) for a layout, Render.js frustum height and
// the stage height in CSS px (readability floor; Infinity = none).
/** @param {LayoutClass} layout @param {number} frustumHeight @param {number} [stageHeight] @param {ViewBounds} [out] */
export function viewBounds(layout, frustumHeight, stageHeight = Infinity, out = { base: 0, max: 0 }) {
    const spec = VIEW_HEIGHTS[layout] ?? VIEW_HEIGHTS.desktop;
    out.base = spec.base > 0 ? spec.base : frustumHeight;
    const max = spec.max > 0 ? spec.max : out.base * (spec.scale ?? 1);
    out.max = Math.max(out.base, Math.min(max, stageHeight / MIN_PX_PER_UNIT));
    return out;
}

// View height (u) that shows `seconds` of route at `speed` ahead of a rider
// at x-fraction `fraction`, for a viewport `aspect` (width / height).
/** @param {number} speed @param {number} fraction @param {number} aspect @param {number} [seconds] */
export function lookAheadViewHeight(speed, fraction, aspect, seconds = LOOK_AHEAD_SECONDS) {
    return (Math.max(0, speed) * seconds + LOOK_MARGIN) / (Math.max(0.05, 1 - fraction) * Math.max(aspect, 0.05));
}

// Rider x fraction at a (filtered) speed: the profile's, eased left by up to
// SPEED_LEAN_MAX toward the cap, never past the band's left edge.
/** @param {FrameProfile} profile @param {number} speed */
export function speedFraction(profile, speed) {
    const t = THREE.MathUtils.smoothstep(speed, 8, SPEED_CAP);
    return Math.max(profile.band[0] + 0.005, profile.x - SPEED_LEAN_MAX * t);
}

// Rider x fraction for the follow: the speed lean, the fork look (forkX) and,
// once the look-ahead need exceeds the widest view (`maxHeight`), a further
// lean toward the band's left edge so as much route as possible shows ahead.
/** @param {FrameProfile} profile @param {number} speedHold @param {number} lookSpeed @param {number} look @param {number} aspect @param {number} maxHeight */
export function leadFraction(profile, speedHold, lookSpeed, look, aspect, maxHeight) {
    const lean = Math.min(speedFraction(profile, speedHold), profile.x + (profile.forkX - profile.x) * look);
    const reach = 1 - (Math.max(0, lookSpeed) * LOOK_AHEAD_SECONDS + LOOK_MARGIN) / Math.max(1e-6, maxHeight * aspect);
    return Math.min(lean, Math.max(profile.band[0] + 0.005, reach));
}

// Low-pass + backlash speed filter (in place on frame.speed / frame.speedHold).
// Returns the look speed: the hold's upper edge (never under a steady speed).
/** @param {{ speed: number, speedHold: number }} frame @param {number} speed @param {number} dt @param {{ rise: number, fall: number, hysteresis: number }} [filter] */
export function filterSpeed(frame, speed, dt, filter = SPEED_FILTER) {
    const rate = speed > frame.speed ? filter.rise : filter.fall;
    frame.speed += (speed - frame.speed) * (1 - Math.exp(-rate * dt));
    frame.speedHold = Math.max(frame.speed - filter.hysteresis, Math.min(frame.speed + filter.hysteresis, frame.speedHold));
    return frame.speedHold + filter.hysteresis;
}

// View height (u) that frames a rider at world y `riderY` at fraction `top`
// and ground `groundY` at fraction `bottom` from the top.
/** @param {number} riderY @param {number} groundY @param {number} [top] @param {number} [bottom] */
export function airViewHeight(riderY, groundY, top = AIR_TOP, bottom = AIR_GROUND) {
    return Math.max(0, riderY - groundY) / Math.max(0.05, (bottom - top) * PITCH_COS);
}

// Eases the view height toward the target: out fast in the air, out slowly on
// speed, in slowly and only once grounded (never in the air). Pure.
/** @param {number} current @param {number} target @param {number} dt @param {boolean} airborne @param {{ out: number, air: number, in: number }} [rates] */
export function stepViewHeight(current, target, dt, airborne, rates = ZOOM_RATES) {
    if (!(current > 0)) return target;
    const rate = target > current ? (airborne ? rates.air : rates.out) : (airborne ? 0 : rates.in);
    return current + (target - current) * (1 - Math.exp(-rate * dt));
}

// Ground surface under x for a rider at height `riderY` (the deck when the
// rider is above it on a fork, else the dunes). Pure over the track queries.
/** @param {CameraState} state @param {CourseSource} source @param {number} x @param {number} riderY */
function groundUnder(state, source, x, riderY) {
    const ground = terrainHeight(state, x);
    const deck = skywayHeight(source, x, ground);
    return deck !== null && riderY >= deck + RIDER_FOOT - 0.1 ? deck : ground;
}

// Ballistic landing of the current air: a mirror of runtime/Simulation.js's
// airborne fixed step (V6, ISS-043), reusing its pure rules instead of an
// approximation. Per 1/120 s step, like the runtime: travel speed via
// nextTravelSpeed (air drag, cap ease, floor), x += speed·dt, gravity =
// airGravity(speed) × DIVE_GRAVITY while a « plongée » is held past a grab tap
// (state.diving && pressed: the hold is assumed to continue), vy −= g·dt,
// y += vy·dt, then contact exactly as the runtime resolves it: over a chasm
// only its pit floor (the runtime's fall), else landingRoute() (the one-way
// deck incl. its rising entry ramp, skipSkywayRamp, far edges of deck gaps,
// ground rising into the rider). A Flow cap bonus ends on its own timer. Rails are not predicted (a latch is a landing
// the camera does not need to frame early). To stay cheap the track is only
// queried every LAND_PROBE steps; a probe near or past a surface re-runs those
// steps with the exact per-step contact test. ≤ 7 s of air (LAND_STEPS).
// Writes { valid, x, y (rider y at touchdown), ground (surface y), t (s) }.
const LAND_PROBE = 4, LAND_NEAR = 0.2;
/** @type {AirSim} */
const sim = { x: 0, y: 0, vy: 0, speed: 0, hold: 0, t: 0, g: 0, prevX: 0, prevY: 0 };
/** @type {AirSim} */
const probe = { x: 0, y: 0, vy: 0, speed: 0, hold: 0, t: 0, g: 0, prevX: 0, prevY: 0 };
/** @param {AirSim} to @param {AirSim} from */
function copySim(to, from) {
    to.x = from.x; to.y = from.y; to.vy = from.vy; to.speed = from.speed; to.hold = from.hold; to.t = from.t;
    to.g = from.g; to.prevX = from.prevX; to.prevY = from.prevY;
}
// capBonus lasts flowEnd s (Flow's timeLeft: it ends on schedule in the air).
/** @param {AirSim} s @param {ReturnType<typeof travelProfile>} profile @param {number} capBonus @param {number} flowEnd @param {boolean} diving */
function airStep(s, profile, capBonus, flowEnd, diving) {
    s.t += LAND_DT;
    s.speed = nextTravelSpeed(s.speed, 0, false, LAND_DT, false, profile, s.t <= flowEnd ? capBonus : 0);
    s.prevX = s.x;
    s.x += s.speed * LAND_DT;
    s.hold += LAND_DT;
    s.g = airGravity(s.speed) * (diving && s.hold > GRAB_TAP ? DIVE_GRAVITY : 1);
    s.vy -= s.g * LAND_DT;
    s.y += s.vy * LAND_DT;
    // The runtime's own previous-y expression (Simulation.js airborne branch).
    s.prevY = s.y - (s.vy + s.g * LAND_DT) * LAND_DT;
}
// Exact runtime contact for the step just taken: null or the surface y.
/** @param {CameraState} state @param {CourseSource} source @param {AirSim} s @returns {number | null} */
function contactOf(state, source, s) {
    const ground = terrainHeight(state, s.x);
    if (gapAt(source, s.x)) return s.y <= ground + RIDER_FOOT ? ground : null;
    const route = landingRoute(source, s.x, s.prevY, s.y, s.vy, ground,
        { previousX: s.prevX, previousGroundHeight: terrainHeight(state, s.prevX), skipSkywayRamp: !!state.skipSkywayRamp });
    if (route === 'skyway') return skywayHeight(source, s.x, ground);
    return route === 'ground' ? ground : null;
}
/** @param {CameraState} state @param {Landing} [out] */
export function predictLanding(state, out = { valid: false, x: 0, y: 0, t: 0, ground: 0 }) {
    const source = course(state);
    const speed = Math.max(0, state.speed);
    out.valid = false;
    if (!source) return out;
    if (state.wing) {
        // Gliding: thermals lift unpredictably; frame the ground a second ahead.
        out.x = state.x + speed;
        out.ground = groundUnder(state, source, out.x, state.y);
        out.y = out.ground + RIDER_FOOT;
        out.t = Infinity;
        out.valid = true;
        return out;
    }
    const profile = travelProfile(state.mode), capBonus = state.speedCapBonus ?? 0;
    const diving = !!state.diving && !!state.pressed;
    const flowEnd = state.flow?.active && capBonus > 0 ? Math.max(0, state.flow.timeLeft ?? Infinity) : Infinity;
    sim.x = state.x; sim.y = state.y; sim.vy = state.vy; sim.speed = state.speed; sim.hold = state.holdTime ?? 0; sim.t = 0;
    sim.g = 0; sim.prevX = state.x; sim.prevY = state.y;
    // Deck (as if unbroken) under the probe start: the deck only catches a rider above it.
    let deckBefore = skywayProfileHeight(source, sim.x, terrainHeight(state, sim.x));
    for (let i = 0; i < LAND_STEPS; i += LAND_PROBE) {
        copySim(probe, sim);
        const aboveDeck = deckBefore !== null && probe.y >= deckBefore + RIDER_FOOT - LAND_NEAR;
        for (let k = 0; k < LAND_PROBE; k++) airStep(sim, profile, capBonus, flowEnd, diving);
        const ground = terrainHeight(state, sim.x);
        const deck = skywayProfileHeight(source, sim.x, ground);
        const near = sim.y <= ground + RIDER_FOOT + LAND_NEAR
            || (aboveDeck && deck !== null && sim.y <= deck + RIDER_FOOT + LAND_NEAR)
            || (gapAt(source, probe.x) !== gapAt(source, sim.x));
        deckBefore = deck;
        if (!near) continue;
        // Re-run these steps with the runtime's per-step contact test.
        copySim(sim, probe);
        for (let k = 0; k < LAND_PROBE; k++) {
            airStep(sim, profile, capBonus, flowEnd, diving);
            const surface = contactOf(state, source, sim);
            if (surface === null) continue;
            out.x = sim.x; out.t = (i + k + 1) * LAND_DT; out.ground = surface; out.y = surface + RIDER_FOOT;
            out.valid = true;
            return out;
        }
    }
    out.x = sim.x; out.t = LAND_STEPS * LAND_DT; out.ground = terrainHeight(state, sim.x); out.y = out.ground + RIDER_FOOT;
    out.valid = true;
    return out;
}

// Lowest ground surface between the rider and `toX` (chasm pits skipped: the
// void is not a landing zone), sampled GROUND_SAMPLES + 1 times. Pure.
/** @param {CameraState} state @param {number} toX */
export function lowestGround(state, toX) {
    const source = course(state);
    let lowest = Infinity;
    const span = Math.max(0, toX - state.x);
    for (let i = 0; i <= GROUND_SAMPLES; i++) {
        const x = state.x + (span * i) / GROUND_SAMPLES;
        if (i > 0 && gapAt(source, x)) continue;
        const ground = groundUnder(state, source, x, state.y);
        if (ground < lowest) lowest = ground;
    }
    return lowest;
}

// Next hazard on the rider's line whose start lies in (x, x + reach]: chasms
// and obstacles on the lower line; on the skyway its deck gaps, then the lower
// line past the deck's end (where the rider comes back down). Writes { x
// (start), kind, distance } (Infinity when none). Pure, allocation-free (reads
// the cached act layouts).
/** @param {CourseSource} source @param {number} x @param {number} reach @param {string} [route] @param {HazardAhead} [out] */
export function nextHazard(source, x, reach, route = 'ground', out = { x: Infinity, kind: null, distance: Infinity }) {
    out.x = Infinity; out.kind = null; out.distance = Infinity;
    if (!source || !(x >= 0)) return out;
    const first = Math.floor(x / ACT_LENGTH), last = Math.floor((x + reach) / ACT_LENGTH);
    for (let act = first; act <= last; act++) {
        const layout = actLayout(source, act);
        if (!layout) continue;
        let from = -Infinity;
        if (route === 'skyway' && layout.fork) {
            const deck = layout.fork.gaps ?? [];
            for (let i = 0; i < deck.length; i++) consider(out, deck[i].x0, x, reach, 'deck');
            from = layout.fork.end;
        }
        const gaps = layout.gaps ?? [], rocks = layout.rocks ?? [];
        for (let i = 0; i < gaps.length; i++) if (gaps[i].x0 >= from) consider(out, gaps[i].x0, x, reach, 'chasm');
        for (let i = 0; i < rocks.length; i++) if (rocks[i].x0 >= from) consider(out, rocks[i].x0, x, reach, rocks[i].kind ?? 'rock');
    }
    return out;
}

/** @param {HazardAhead} out @param {number} start @param {number} x @param {number} reach @param {string} kind */
function consider(out, start, x, reach, kind) {
    const distance = start - x;
    if (distance > 0 && distance <= reach && distance < out.distance) {
        out.distance = distance; out.x = start; out.kind = kind;
    }
}

// Shake offset (u) at time t for amplitude a: two incommensurate sines per axis.
/** @param {number} t @param {number} amplitude @param {Vec2} [out] */
export function shakeOffset(t, amplitude, out = { x: 0, y: 0 }) {
    const tau = 2 * Math.PI;
    out.x = amplitude * (0.6 * Math.sin(tau * 7.3 * t) + 0.4 * Math.sin(tau * 11.9 * t + 1.7));
    out.y = amplitude * (0.6 * Math.sin(tau * 9.1 * t + 0.5) + 0.4 * Math.sin(tau * 13.7 * t + 2.9));
    return out;
}

// Landing-kick severity 0..1 from the fall speed and air time of a touchdown.
/** @param {number} fallVy @param {number} airTime */
export function kickSeverity(fallVy, airTime) {
    return Math.max(THREE.MathUtils.smoothstep(-fallVy, 12, 26), THREE.MathUtils.smoothstep(airTime, 1, 2.4));
}

// Critically damped kick spring (in place), sub-stepped for stability.
/** @param {{ kick: number, kickV: number }} frame @param {number} dt */
function stepKick(frame, dt) {
    let left = dt;
    while (left > 1e-6) {
        const h = Math.min(left, 1 / 120);
        frame.kickV += (-KICK_OMEGA * KICK_OMEGA * frame.kick - 2 * KICK_OMEGA * frame.kickV) * h;
        frame.kick += frame.kickV * h;
        left -= h;
    }
    if (Math.abs(frame.kick) < 1e-4 && Math.abs(frame.kickV) < 1e-3) { frame.kick = 0; frame.kickV = 0; }
}

/** @param {number} t */
function smootherstep(t) {
    const k = Math.max(0, Math.min(1, t));
    return k * k * k * (k * (k * 6 - 15) + 10);
}

// ---------------------------------------------------------------- pose plumbing
// Orthographic zoom that turns Render.js's frustum into the profile's base view
// height (1 when none is requested, and never a zoom-out if Render.js already matches).
/** @param {CameraState} state @param {FrameProfile} profile */
function profileZoom(state, profile) {
    if (!profile.viewHeight) return 1;
    return Math.min(1, (cameraOf(state).top - cameraOf(state).bottom) / profile.viewHeight);
}

// Resting play zoom for the current stage layout (photo mode re-bases on it
// after a rotation or resize changed the layout).
/** @param {CameraState} state */
export function playZoom(state) {
    return profileZoom(state, profileFor(state));
}

/** @param {CameraState} state @param {number} zoom */
function applyZoom(state, zoom) {
    frameState(state).zoom = zoom;
    if (Math.abs(cameraOf(state).zoom - zoom) < 1e-5) return;
    cameraOf(state).zoom = zoom;
    cameraOf(state).updateProjectionMatrix();
}

// Applies a view height (u) through the orthographic zoom.
/** @param {CameraState} state @param {CameraFrame} frame @param {number} height */
function applyViewHeight(state, frame, height) {
    frame.viewHeight = height;
    applyZoom(state, (cameraOf(state).top - cameraOf(state).bottom) / height);
}

// Every pose writer except the follow: no shake / kick offsets on top.
/** @param {CameraState} state @param {number} x @param {number} y */
function setPose(state, x, y) {
    const frame = frameState(state);
    frame.offX = 0;
    frame.offY = 0;
    cameraOf(state).position.x = x;
    cameraOf(state).position.y = y;
    cameraOf(state).lookAt(x, y - 1.4, -8);
}

/** @param {CameraState} state */
function profileFor(state) {
    const frame = frameState(state);
    frame.layout = layoutClass(stageOf(state).clientWidth, stageOf(state).clientHeight);
    return FRAME_PROFILES[frame.layout];
}

/** @param {CameraState} state @param {CameraFrame} frame */
function resetDynamics(state, frame) {
    frame.speed = frame.speedHold = Math.max(0, state.speed ?? 0);
    frame.flow = 0; frame.storm = 0; frame.shake = 0; frame.punch = 0; frame.lastChance = false;
    frame.kick = 0; frame.kickV = 0; frame.respawnT = 1; frame.caughtTime = 0;
    frame.wasGrounded = true; frame.airVy = 0; frame.airTime = 0; frame.lastX = state.x;
    frame.falls = state.chasmFalls ?? 0;
    frame.landing.valid = false;
}

// Idle framing after a level is loaded (before Start).
/** @param {CameraState} state */
export function frameLevelPreview(state) {
    const frame = frameState(state);
    frame.look = 0;
    resetDynamics(state, frame);
    applyViewHeight(state, frame, cameraOf(state).top - cameraOf(state).bottom);
    frame.targetHeight = frame.viewHeight;
    setPose(state, 9, 7);
}

/** @param {CameraState} state */
export function snapCameraToSpawn(state) {
    const profile = profileFor(state);
    const frame = frameState(state);
    const camera = cameraOf(state);
    frame.look = forkLook(state.x, course(state));
    resetDynamics(state, frame);
    const frustumHeight = camera.top - camera.bottom;
    const aspect = (camera.right - camera.left) / Math.max(frustumHeight, 1e-6);
    const bounds = viewBounds(frame.layout, frustumHeight, stageOf(state).clientHeight, frame.bounds);
    const lookSpeed = frame.speedHold + SPEED_FILTER.hysteresis;
    const fraction = leadFraction(profile, frame.speedHold, lookSpeed, frame.look, aspect, bounds.max);
    const height = THREE.MathUtils.clamp(lookAheadViewHeight(lookSpeed, fraction, aspect), bounds.base, bounds.max);
    applyViewHeight(state, frame, height);
    frame.targetHeight = height;
    const width = height * aspect;
    setPose(state, state.x + (0.5 - fraction) * width,
        clampCameraY(state, state.y, cameraYFor(state, state.y, profile.y), profile.band));
    updateRiderScreen(state);
}

/** @param {number} x */
export function vistaLift(x) {
    // One brief, spatial framing beat around each biome's existing landmark;
    // gone before the first fork and independent of frame rate or run duration.
    if (x < 8 || x > 30) return 0;
    return 0.6 * Math.min(1, (x - 8) / 8, (30 - x) / 8);
}

// Title / results pose around the idle rider (no simulation step, no scoring).
// The view height eases back to the frustum (zoom 1); reduced motion cuts.
/** @param {CameraState} state @param {CameraFrame} frame @param {'title' | 'results'} mode @param {number} delta @param {number} [rate] */
function frameMenu(state, frame, mode, delta, rate = MENU_RATE) {
    const menu = MENU_PROFILES[frame.layout];
    const still = prefersReducedMotion(state.settings);
    frame.look = 0;
    const damping = still ? 1 : 1 - Math.exp(-rate * delta);
    const rest = cameraOf(state).top - cameraOf(state).bottom;
    const height = frame.viewHeight > 0 ? THREE.MathUtils.lerp(frame.viewHeight, rest, damping) : rest;
    applyViewHeight(state, frame, Math.abs(height - rest) < 0.01 ? rest : height);
    frame.targetHeight = rest;
    if (mode === 'title' && !still) frame.menuTime += delta;
    const drift = mode === 'title' && !still ? titleDrift(frame.menuTime, frame.drift) : null;
    const width = (cameraOf(state).right - cameraOf(state).left) / cameraOf(state).zoom;
    // The drift is added after the spawn clamp (which reserves its amplitude),
    // so it keeps its full sine near x = 0 instead of flattening against the edge.
    const minX = (0.5 - menu.cover) * width - 0.5 + TITLE_DRIFT.ax;
    const targetX = Math.max(state.x + (0.5 - menu.x) * width, minX) + (drift ? drift.x : 0);
    const lift = menu.lift + (mode === 'results' ? RESULTS_LIFT : 0);
    const targetY = cameraYFor(state, state.y, menu.y) + lift + (drift ? drift.y : 0);
    // Reduced motion: camera changes are cuts, not blends (presentation.md §3.3).
    const x = THREE.MathUtils.lerp(cameraOf(state).position.x - frame.offX, targetX, damping);
    const y = THREE.MathUtils.lerp(cameraOf(state).position.y - frame.offY, targetY, damping);
    setPose(state, x, y);
    updateRiderScreen(state);
}

// Libre catch (storm:caught → endRun('storm')): the pose holds STORM_HOLD s so
// the wall engulfs the rider on screen (a slow push-in unless reduced motion),
// then the results blend runs at a slower rate. True while holding.
/** @param {CameraState} state @param {CameraFrame} frame @param {number} delta @param {boolean} still */
function holdForStorm(state, frame, delta, still) {
    if (!(state.storm?.caught && state.finished)) return false;
    if (frame.caughtTime >= STORM_HOLD) return false;
    frame.caughtTime += delta;
    if (!still && frame.viewHeight > 0) applyViewHeight(state, frame, frame.viewHeight * (1 - 0.03 * delta));
    setPose(state, cameraOf(state).position.x - frame.offX, cameraOf(state).position.y - frame.offY);
    updateRiderScreen(state);
    return true;
}

/** @param {CameraState} state @param {number} delta @param {number} simulationTime */
export function followRider(state, delta, simulationTime) {
    const profile = profileFor(state);
    const frame = frameState(state);
    const mode = cameraMode(state);
    frame.mode = mode;
    if (mode === 'photo') {
        framePhoto(state, delta);
        return;
    }
    const still = prefersReducedMotion(state.settings);
    if (!state.storm?.caught) frame.caughtTime = 0;
    if (mode !== 'follow') {
        if (holdForStorm(state, frame, delta, still)) return;
        frameMenu(state, frame, mode, delta, frame.caughtTime > 0 ? CAUGHT_MENU_RATE : MENU_RATE);
        return;
    }
    const camera = cameraOf(state);
    const step = Math.max(delta, simulationTime);
    const running = state.playing && !state.paused;
    const source = course(state);
    const band = profile.band;
    const frustumHeight = camera.top - camera.bottom;
    const aspect = (camera.right - camera.left) / Math.max(frustumHeight, 1e-6);
    const bounds = viewBounds(frame.layout, frustumHeight, stageOf(state).clientHeight, frame.bounds);
    if (!(frame.viewHeight > 0)) frame.viewHeight = frustumHeight / (camera.zoom || 1);
    frame.time += step;
    // Teleports (a chasm fall: pit floor → far lip + 2; any other horizontal
    // reposition) ease instead of cutting. Vertical snaps (rail latches, deck
    // landings) are ordinary follow moves.
    const falls = state.chasmFalls ?? 0;
    const teleported = running && Number.isFinite(frame.lastX) && (falls !== frame.falls
        || Math.abs(state.x - frame.lastX) > TELEPORT_MIN + Math.abs(state.speed) * step * 1.5);
    frame.lastX = state.x;
    frame.falls = falls;
    // Fork look-ahead eases in/out (≈0.5 s) instead of snapping.
    const lookTarget = running ? forkLook(state.x, source) : 0;
    frame.look = THREE.MathUtils.lerp(frame.look, lookTarget, 1 - Math.exp(-2 * step));
    const lookSpeed = running ? filterSpeed(frame, state.speed, step) : frame.speedHold + SPEED_FILTER.hysteresis;
    const airborne = !state.grounded && !state.rail;

    // --- storm / Flow blends (Libre storm only while running; the grace period,
    // storm.active false, reads as danger 0: VfxRules.stormDanger).
    const storm = state.storm;
    const stormFrame = stormFrameFor(frame.layout);
    const stormOn = running && !!storm?.enabled && !storm.caught && storm.active !== false;
    const stormTarget = stormOn ? THREE.MathUtils.smoothstep(stormDanger(storm), stormFrame.from, stormFrame.to) : 0;
    // V6: the framing holds through the engulf (caught, still running ≤ 0.8 s):
    // the rider no longer drifts back left while the sand sweeps in.
    if (!(running && storm?.enabled && storm.caught)) frame.storm += (stormTarget - frame.storm) * (1 - Math.exp(-stormFrame.rate * step));
    const lastChance = stormOn && !!storm.lastChance;
    if (lastChance && !frame.lastChance && !still) frame.punch = STORM_PUNCH;
    frame.lastChance = lastChance;
    frame.punch = still ? 0 : frame.punch * Math.exp(-PUNCH_DECAY * step);
    frame.shake += ((lastChance && !still ? 1 : 0) - frame.shake) * (1 - Math.exp(-SHAKE_RATE * step));
    frame.flow += ((running && state.flow?.active ? 1 : 0) - frame.flow) * (1 - Math.exp(-FLOW_RATE * step));

    // --- rider x fraction: speed lean, fork look, storm back-off.
    let fraction = leadFraction(profile, frame.speedHold, lookSpeed, frame.look, aspect, bounds.max);
    const lookFraction = fraction;
    const currentWidth = frame.viewHeight * aspect;
    if (frame.storm > 0 && storm) {
        const needed = (Math.max(0, state.x - storm.x) + stormFrame.margin) / currentWidth;
        fraction = Math.min(band[1] - 0.03, fraction + THREE.MathUtils.clamp(needed - fraction, 0, stormFrame.shift) * frame.storm);
    }

    // --- view height: look-ahead need, big-air need, Flow / storm feel.
    let target = THREE.MathUtils.clamp(lookAheadViewHeight(lookSpeed, lookFraction, aspect), bounds.base, bounds.max);
    const landing = frame.landing;
    let groundRef = Infinity, airNeed = 0;
    if (airborne && source) {
        predictLanding(state, landing);
        const rightEdge = state.x + (1 - fraction) * currentWidth;
        groundRef = lowestGround(state, Math.min(landing.valid ? landing.x : rightEdge, rightEdge));
        if (landing.valid && landing.x <= rightEdge) groundRef = Math.min(groundRef, landing.ground);
        airNeed = Math.min(airViewCap(bounds, stageOf(state).clientHeight), airViewHeight(state.y, groundRef, AIR_TOP, AIR_GROUND));
        target = Math.max(target, airNeed);
    } else landing.valid = false;
    target *= (1 + FLOW_ZOOM * frame.flow) * (1 + stormFrame.zoom * frame.storm) * (1 + frame.punch);
    // Flow / storm / punch stop at max × VIEW_OVERSHOOT; only the big-air need may
    // go past it, up to airViewCap (identical to V4 whenever airNeed ≤ that).
    target = Math.max(Math.min(target, bounds.max * VIEW_OVERSHOOT), airNeed);
    frame.targetHeight = target;
    // Reduced motion keeps the (slow) zoom: it is what shows the route ahead.
    applyViewHeight(state, frame, stepViewHeight(frame.viewHeight, target, step, airborne));
    const width = frame.viewHeight * aspect;

    // --- targets. Every layout compensates the follow lag (x always, y on the
    // way down so the landing zone never trails above the frame).
    const lag = running ? state.speed / FOLLOW_RATE : 0;
    const targetX = state.x + (0.5 - fraction) * width + lag;
    let targetY = clampCameraY(state, state.y,
        cameraYFor(state, state.y, airFraming(state, profile)) + vistaLift(state.x % ACT_LENGTH), band);
    const yLead = airborne && running && state.vy < 0 ? state.vy / FOLLOW_RATE : 0;
    if (airborne) {
        targetY += yLead;
        if (groundRef < Infinity) targetY = Math.min(targetY, cameraYFor(state, groundRef, AIR_GROUND));
        targetY = Math.max(targetY, cameraYFor(state, state.y, AIR_TOP));
    }

    // --- damped follow from the base pose (without last frame's shake / kick).
    const baseX = camera.position.x - frame.offX, baseY = camera.position.y - frame.offY;
    // Match follow time to the actual fixed steps on slow frames. RAF may
    // stall while the accumulator catches up by more than Timer's 50 ms cap.
    const damping = 1 - Math.exp(-FOLLOW_RATE * step);
    let x = THREE.MathUtils.lerp(baseX, targetX, damping);
    let y = THREE.MathUtils.lerp(baseY, targetY, damping);
    if (teleported) {
        frame.respawnFromX = baseX;
        frame.respawnFromY = baseY;
        frame.respawnT = still ? 1 : 0;
        frame.kick = 0; frame.kickV = 0;
        if (still) { x = targetX - lag; y = targetY - yLead; }
    }
    const respawning = frame.respawnT < 1;
    if (respawning) {
        frame.respawnT = Math.min(1, frame.respawnT + step / RESPAWN_SECONDS);
        // Toward the steady pose the damped follow settles on (target − lead).
        const e = smootherstep(frame.respawnT);
        x = THREE.MathUtils.lerp(frame.respawnFromX, targetX - lag, e);
        y = THREE.MathUtils.lerp(frame.respawnFromY, targetY - yLead, e);
    }
    // Hard play-frame limits: the damped follow may lag (fast falls, sudden
    // speed loss on a wipeout), but the rider never leaves its band, so the HUD
    // zones stay clear. Jump apexes may rise above the band (AIR_TOP in big
    // airs). A respawn ease is exempt (≤ RESPAWN_SECONDS).
    if (!respawning) {
        x = THREE.MathUtils.clamp(x, state.x + (0.5 - band[1]) * width, state.x + (0.5 - band[0]) * width);
        const top = airborne ? Math.min(band[2] - 0.08, AIR_TOP_HARD) : band[2] - 0.08;
        if (airborne && landing.valid && landing.t < LANDING_GUARD && state.vy < 0) {
            y = Math.min(y, cameraYFor(state, landing.ground, AIR_GROUND_HARD));
        }
        y = THREE.MathUtils.clamp(y, cameraYFor(state, state.y, top), cameraYFor(state, state.y, band[3]));
    }

    // --- landing kick (big airs), last-chance shake: offsets on top of the base pose.
    const grounded = !airborne;
    if (!teleported && grounded && !frame.wasGrounded && !still && running) {
        frame.kickV -= KICK_SPEED * kickSeverity(frame.airVy, frame.airTime) * (frame.viewHeight / 18);
    }
    if (airborne) { frame.airVy = state.vy; frame.airTime = state.airTime ?? 0; }
    frame.wasGrounded = grounded;
    if (still) { frame.kick = 0; frame.kickV = 0; } else stepKick(frame, step);
    let offX = 0, offY = frame.kick;
    if (frame.shake > 1e-3 && !still) {
        const params = storm?.params;
        const closeness = storm && params && params.lastChanceGap > 0 ? 1 - THREE.MathUtils.clamp((state.x - storm.x) / params.lastChanceGap, 0, 1) : 1;
        const shake = shakeOffset(frame.time, SHAKE_AMP * frame.shake * (0.6 + 0.4 * closeness) * (frame.viewHeight / 18), frame.shakeOut);
        offX += shake.x;
        offY += shake.y;
    }
    camera.position.x = x + offX;
    camera.position.y = y + offY;
    frame.offX = offX;
    frame.offY = offY;
    camera.lookAt(camera.position.x, camera.position.y - 1.4, -8);
    updateHazardCue(state, frame, source, x + width / 2);
    updateRiderScreen(state);
}

// Telegraph for the HUD (UiAgent: edge chevron). frame.hazard = { x, kind,
// distance, seconds, inView } for the nearest hazard ahead, and { cue, cueX,
// cueKind, cueSeconds } for the first one still beyond the right edge: cue is
// true while that one is ≤ LOOK_AHEAD_SECONDS away (+ 2 frames of margin).
// Portrait cannot show 1.2 s of route at Flow speeds (≈ 8 u ahead at max
// zoom): the cue covers the difference. Allocation-free.
/** @param {CameraState} state @param {CameraFrame} frame @param {CourseSource} source @param {number} rightEdge */
function updateHazardCue(state, frame, source, rightEdge) {
    const hazard = frame.hazard, beyond = frame.hazardBeyond;
    const speed = Math.max(1, state.speed);
    const reach = speed * LOOK_AHEAD_SECONDS * 1.5 + 4;
    nextHazard(source, state.x, reach, state.route, hazard);
    hazard.seconds = hazard.distance / speed;
    hazard.inView = hazard.x <= rightEdge;
    nextHazard(source, Math.max(state.x, rightEdge), reach, state.route, beyond);
    hazard.cueX = beyond.x;
    hazard.cueKind = beyond.kind;
    hazard.cueSeconds = (beyond.x - state.x) / speed;
    hazard.cue = state.playing && beyond.kind !== null && hazard.cueSeconds <= LOOK_AHEAD_SECONDS + 0.035;
}

// Rider y fraction for the follow: the profile's, eased toward the top of the
// band while the rider is high above the ground (big Flow airs). Allocation-free.
/** @param {CameraState} state @param {FrameProfile} [profile] */
export function airFraming(state, profile = FRAME_PROFILES.desktop) {
    if (state.grounded || !state.track) return profile.y;
    const clearance = state.y - state.track.terrainHeight(state.x);
    const t = THREE.MathUtils.smoothstep(clearance, AIR_FRAME_CLEARANCE[0], AIR_FRAME_CLEARANCE[1]);
    return THREE.MathUtils.lerp(profile.y, profile.band[2] - AIR_FRAME_TOP, t);
}

// Rider screen position in CSS px (for the HUD overlap check and debug
// tooling); allocation-free.
/** @param {CameraState} state */
export function updateRiderScreen(state) {
    const frame = frameState(state);
    const width = Math.max(state.stage?.clientWidth ?? 1, 1), height = Math.max(state.stage?.clientHeight ?? 1, 1);
    const viewHeight = (cameraOf(state).top - cameraOf(state).bottom) / cameraOf(state).zoom;
    const viewWidth = (cameraOf(state).right - cameraOf(state).left) / cameraOf(state).zoom;
    const screenX = state.x - cameraOf(state).position.x;
    const screenY = (state.y - cameraOf(state).position.y) * PITCH_COS + PITCH_SHIFT;
    frame.riderScreen.x = (0.5 + screenX / viewWidth) * width;
    frame.riderScreen.y = (0.5 - screenY / viewHeight) * height;
    frame.riderScreen.pxPerUnit = height / viewHeight;
}

// ---------------------------------------------------------------- photo mode (R3)
// PhotoMode.js owns `state.photo` (entry pose, target view, limits) and the input;
// this section owns the math and the per-frame pose. The simulation is paused,
// so state.x never moves and the streamed chunks (current ±2) stay put.
//
// Limits (presentation.md §4.11, risk R5):
//  - pan: the visible rectangle stays inside the entry view grown by ±PHOTO_PAN,
//    cut to the streamed chunk range (never past unbuilt terrain) except where
//    the entry view itself already showed it (spawn: the play frame sees x < 0);
//  - zoom: in only, up to PHOTO_ZOOM_MAX × the entry zoom, never out past the
//    entry / resting play zoom (V4: Environment refits the sky plane to the
//    zoomed frustum every frame, so no zoom shows its edge; the limit keeps the
//    photo framing inside the streamed, already-seen world).
export const PHOTO_PAN = Object.freeze({ x: 8, y: 4 });
export const PHOTO_ZOOM_MAX = 2.2;
const PHOTO_RATE = 14;       // keyboard / wheel easing (pointer drags are direct)

// Resting play view height (world units; Environment.resize's base sky size).
/** @param {number} width @param {number} height */
export function skyViewHeight(width, height) {
    if (width < 700 && width / Math.max(height, 1) < 0.85) return 17.25;
    return width < 700 ? 15 : 18;
}

// [min, max) world x covered by the streamed chunks, or null when none.
/** @param {Iterable<number>} chunkIndices @param {number} chunkSize @returns {{ min: number, max: number } | null} */
export function loadedRange(chunkIndices, chunkSize) {
    let first = Infinity, last = -Infinity;
    for (const index of chunkIndices) {
        if (index < first) first = index;
        if (index > last) last = index;
    }
    return first > last ? null : { min: first * chunkSize, max: (last + 1) * chunkSize };
}

// entry: { x, y, zoom } camera pose when photo mode opened; frustum: { width,
// height } of the camera at zoom 1; loaded: loadedRange(). Pure.
/** @param {PhotoView} entry @param {Frustum} frustum @param {number} skyHeight @param {{ min: number, max: number } | null} [loaded] @param {Vec2} [pan] @param {number} [zoomMax] @returns {PhotoLimits} */
export function photoLimits(entry, frustum, skyHeight, loaded = null, pan = PHOTO_PAN, zoomMax = PHOTO_ZOOM_MAX) {
    const entryZoom = entry.zoom > 0 ? entry.zoom : 1;
    const halfWidth = frustum.width / (2 * entryZoom), halfHeight = frustum.height / (2 * entryZoom);
    const skyZoom = skyHeight > 0 ? frustum.height / skyHeight : entryZoom;
    let left = entry.x - halfWidth - pan.x, right = entry.x + halfWidth + pan.x;
    if (loaded) {
        left = Math.min(entry.x - halfWidth, Math.max(left, loaded.min));
        right = Math.max(entry.x + halfWidth, Math.min(right, loaded.max));
    }
    return {
        minZoom: Math.min(entryZoom, skyZoom), maxZoom: entryZoom * zoomMax,
        left, right, bottom: entry.y - halfHeight - pan.y, top: entry.y + halfHeight + pan.y
    };
}

/** @param {number} value @param {number} low @param {number} high */
function clampCentered(value, low, high) {
    return low > high ? (low + high) / 2 : Math.max(low, Math.min(high, value));
}

// Clamps view { x, y, zoom } in place so the visible rectangle stays inside limits.
/** @param {PhotoView} view @param {PhotoLimits} limits @param {Frustum} frustum */
export function clampPhotoView(view, limits, frustum) {
    view.zoom = Math.max(limits.minZoom, Math.min(limits.maxZoom, view.zoom));
    const halfWidth = frustum.width / (2 * view.zoom), halfHeight = frustum.height / (2 * view.zoom);
    view.x = clampCentered(view.x, limits.left + halfWidth, limits.right - halfWidth);
    view.y = clampCentered(view.y, limits.bottom + halfHeight, limits.top - halfHeight);
    return view;
}

// Zooms by `factor` about a focus point (camera-plane units) that stays under
// the cursor / pinch centre, then clamps. Pure apart from mutating `view`.
/** @param {PhotoView} view @param {number} factor @param {PhotoLimits} limits @param {Frustum} frustum @param {number} [focusX] @param {number} [focusY] */
export function zoomPhotoView(view, factor, limits, frustum, focusX = view.x, focusY = view.y) {
    const zoom = Math.max(limits.minZoom, Math.min(limits.maxZoom, view.zoom * factor));
    const keep = view.zoom / zoom;
    view.x = focusX - (focusX - view.x) * keep;
    view.y = focusY - (focusY - view.y) * keep;
    view.zoom = zoom;
    return clampPhotoView(view, limits, frustum);
}

// Per frame while photo mode is active: ease toward the target view, or cut
// (pointer drags, capture, reduced motion). No horizon roll, no drift.
/** @param {CameraState} state @param {number} delta */
function framePhoto(state, delta) {
    const photo = state.photo, camera = cameraOf(state);
    if (!photo || !photo.view) return;
    const view = photo.view;
    const cut = photo.snap || prefersReducedMotion(state.settings);
    photo.snap = false;
    const t = cut ? 1 : 1 - Math.exp(-PHOTO_RATE * delta);
    applyZoom(state, cut ? view.zoom : THREE.MathUtils.lerp(camera.zoom, view.zoom, t));
    setPose(state, THREE.MathUtils.lerp(camera.position.x, view.x, t), THREE.MathUtils.lerp(camera.position.y, view.y, t));
    updateRiderScreen(state);
}

// Exit: cut back to the pose photo mode was entered from.
/** @param {CameraState} state @param {PhotoView | null | undefined} pose */
export function restoreCameraPose(state, pose) {
    if (!state.camera || !pose) return;
    applyZoom(state, pose.zoom);
    // The follow resumes from this zoom (no pop back to the pre-photo height).
    frameState(state).viewHeight = (cameraOf(state).top - cameraOf(state).bottom) / (pose.zoom || 1);
    setPose(state, pose.x, pose.y);
    updateRiderScreen(state);
}
