import type { FrameProfile, LayoutClass, MenuProfile, ViewBounds } from './Types.ts';

// Camera sits at z 32 looking at (x, y - 1.4, -8); the rider is drawn at z 1.
export const CAMERA_Z = 32;
export const RIDER_Z = 1;
export const PITCH = Math.atan2(1.4, CAMERA_Z + 8);
export const PITCH_COS = Math.cos(PITCH);
// Screen-space offset (world units, up positive) produced by the pitch for z = RIDER_Z.
export const PITCH_SHIFT = (CAMERA_Z - RIDER_Z) * Math.sin(PITCH);
// Moving-target damping (1 - e^(-3.2 t)) trails a target moving at v by ≈ v / 3.2.
export const FOLLOW_RATE = 3.2;
// Horizons 3.0 Flow V1 (PhysicsAgent): the speed lean grows up to the Flow cap
// (40 u/s), and a rider high above the ground is framed higher in its band so
// more of the landing shows. V4: the lean is a rider x-fraction shift (same
// size), never past the band's left edge.
export const SPEED_LEAN_MAX = 0.07; // fraction of the view width at the cap
export const AIR_FRAME_CLEARANCE = Object.freeze([4, 12]); // u above the ground: ease in → full
export const AIR_FRAME_TOP = 0.06; // full air framing: band top − this (inside the hard clamp)

// Rider target as fractions of the viewport (x from left, y from top), the band
// [xMin, xMax, yMin, yMax] the rider must stay in, and the base view height
// (world units; 0 = Render.js's frustum). Portrait shows 17.25 u instead of
// Render.js's 15 u at rest. Portrait also leans further ahead near each fork
// so the upper-route ramp enters the frame before the decision (ISS-023).
export const FRAME_PROFILES: Readonly<Record<LayoutClass, FrameProfile>> = Object.freeze({
    desktop: Object.freeze({
        x: 0.34,
        y: 0.64,
        band: Object.freeze([0.25, 0.45, 0.55, 0.75]),
        viewHeight: 0,
        forkX: 0.34,
    }),
    compact: Object.freeze({
        x: 0.36,
        y: 0.66,
        band: Object.freeze([0.3, 0.45, 0.58, 0.78]),
        viewHeight: 0,
        forkX: 0.36,
    }),
    portrait: Object.freeze({
        x: 0.27,
        y: 0.64,
        band: Object.freeze([0.2, 0.45, 0.55, 0.78]),
        viewHeight: 17.25,
        forkX: 0.2,
    }),
});

// ---------------------------------------------------------------- V4 constants
// View height bounds per layout (world units). base 0 = the frustum height
// (Render.js: 15 under 700 px wide, else 18); max 0 = base × scale.
// Readability floor: never under MIN_PX_PER_UNIT CSS px per world unit (the
// rider is ≈ 1.7 u tall): desktop 720 px / 26 u ≈ 28 px/u, portrait 844 px /
// 23 u ≈ 37 px/u, a 390 px tall landscape phone stops at 21.7 u (18 px/u).
export const MIN_PX_PER_UNIT = 18;
export const VIEW_HEIGHTS: Readonly<Record<LayoutClass, ViewBounds>> = Object.freeze({
    desktop: Object.freeze({ base: 18, max: 26 }),
    compact: Object.freeze({ base: 0, max: 0, scale: 1.4 }),
    portrait: Object.freeze({ base: 17.25, max: 23 }),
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
// Route visible ahead of the rider (seconds at the look speed) + a margin (u).
export const LOOK_AHEAD_SECONDS = 1.2;
export const LOOK_MARGIN = 1;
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
export const LANDING_GUARD = 1.5;
// Ballistic prediction: the runtime's fixed step (Render.js FIXED_STEP), ≤ 7 s of
// air (V6 Flow-speed airs off the skyway reach 5.6 s).
export const LAND_DT = 1 / 120;
export const LAND_STEPS = 840;
export const LAND_PROBE = 4;
export const LAND_NEAR = 0.2;
// V6 « plongée » (Simulation.js DIVE_GRAVITY, pinned equal by journey-camera):
// an air press held past a grab tap within DIVE_WINDOW s of touchdown falls faster.
export const DIVE_GRAVITY = 1.5;
export const RIDER_FOOT = 0.45;
export const GROUND_SAMPLES = 8;
// Flow mode: a slight FOV-like pull-back (× view height), eased.
export const FLOW_ZOOM = 0.06;
export const FLOW_RATE = 1.2;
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
export const STORM_PUNCH = 0.05;
export const PUNCH_DECAY = 4;
export const SHAKE_AMP = 0.09;
export const SHAKE_RATE = 4;
export const STORM_HOLD = 1.3;
export const CAUGHT_MENU_RATE = 0.7;
// Landing kick: critically damped spring (ω, 1/s), impulse (u/s at 18 u view
// height) scaled by the fall speed / air time of the landing. Peak ≈ 0.34 u.
export const KICK_OMEGA = 12;
export const KICK_SPEED = 11;
// Respawn / teleport (chasm fall: ~12 u forward): a fast ease instead of a cut.
export const RESPAWN_SECONDS = 0.5;
export const TELEPORT_MIN = 4;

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
export const MENU_PROFILES: Readonly<Record<LayoutClass, MenuProfile>> = Object.freeze({
    desktop: Object.freeze({ x: 0.64, y: 0.6, lift: 0.5, cover: 0.4 }),
    compact: Object.freeze({ x: 0.7, y: 0.58, lift: 0.4, cover: 0.5 }),
    // Portrait menus are a bottom sheet (≤ 62 % of the height): rider in the top part.
    portrait: Object.freeze({ x: 0.5, y: 0.34, lift: 0.3, cover: 0 }),
});
// Drift: two slow, incommensurate sines (≥ 10 s periods, presentation.md §5.3),
// amplitudes in world units. Off with reduced motion (static pose).
export const TITLE_DRIFT = Object.freeze({ ax: 0.85, periodX: 29, ay: 0.16, periodY: 13 });
export const RESULTS_LIFT = 1.4;
export const MENU_RATE = 1.4; // slower blend than the follow (≈ 1.6 s to settle)
export const MENU_SCREENS = new Set(['title', 'modes', 'missions', 'collection', 'premise']);
// Voyage ending (after chapter V): the results composition, lifted to the sky.
export const RESULT_SCREENS = new Set(['results', 'ending']);

// ---------------------------------------------------------------- photo mode (R3)
export const PHOTO_PAN = Object.freeze({ x: 8, y: 4 });
export const PHOTO_ZOOM_MAX = 2.2;
export const PHOTO_RATE = 14; // keyboard / wheel easing (pointer drags are direct)
