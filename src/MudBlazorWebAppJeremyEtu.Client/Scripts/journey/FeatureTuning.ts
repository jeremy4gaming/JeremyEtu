import { GRAVITY as BASE_GRAVITY, SPEED_CAP as FLOW_SPEED_CAP } from './WorldSequence.ts';
import type { BiomeKind } from './WorldSequence.ts';

// --- Tolerances and numbers (explicit, testable; favour the player) ---
// Airborne gravity at 7.2–20 m/s (WorldSequence.airGravity floats faster riders;
// the wing keeps this value). Rails and the wing keep the 7.2 floor (a slower
// rider is never pushed up to it) and share the Flow cap (Horizons 3.0 V1).
export const GRAVITY = BASE_GRAVITY;
export const SPEED_FLOOR = 7.2;
export const SPEED_CAP = FLOW_SPEED_CAP;
export const RIDER_FOOT = 0.45; // rider origin above the surface it rides
export const RAIL_JOINT = 4; // u between singing joints
export const RAIL_LATCH_TOLERANCE = 0.35; // u above the rail top that still latches
export const RAIL_ENTRY_MARGIN = 0.3; // latch window starts x0 + margin
export const RAIL_EXIT_MARGIN = 1.0; // ... and ends x1 - margin
export const RAIL_ALIGNMENT = 1.3; // rad from upright (= Combo DIFFICULT_ALIGNMENT)
export const RAIL_FRICTION = 0.08; // vs 0.22 on sand; holding never brakes on stone
export const RAIL_PLINTH_LEAD = 12; // u: low plinth before x0 (portrait lead-in telegraph)
export const CADENCE_MIN = 3; // u: last-joint window is max(3 u, 0.22 s × speed)
export const CADENCE_TIME = 0.22;
export const GRAB_MIN_AIR = 0.23; // s of air time at the press (same as the spin delay)
export const GRAB_MAX_ANGLE = 0.6; // rad: near upright only; mid-flip taps stay nudges
export const GRAB_TAP = 0.16; // s: released within this is a tap
export const GRAB_POSE = 0.4; // s of grab pose
export const GRAB_REWIND = 0.15; // s to ease the tap's rotation back
export const GRAB_MAX = 3; // grabs per jump
export const THERMAL_HEIGHT = 12; // column top above its local ground
export const THERMAL_FADE = 2; // lift fades over the top 2 u
export const THERMAL_EDGE = 0.5; // u of tolerance for opening the wing
export const THERMAL_TELEGRAPH_TIME = 1.5; // s of warning ahead of a column ...
export const THERMAL_TELEGRAPH_MIN = 18; // ... and never less than 18 u
export const WING_LIFT = 36; // m/s² inside a column (net +16 with gravity)
export const WING_RISE_MAX = 6; // m/s
export const WING_GRAVITY_SCALE = 0.28; // outside a column, wing held
export const WING_SINK_MAX = 2.4; // m/s
export const WING_SINK_RECOVERY = 14; // m/s² toward the sink cap when opened falling fast
export const WING_DRAG_INSIDE = 1.5; // m/s² horizontal
export const WING_DRAG_OUTSIDE = 0.35;
export const WING_UPRIGHT_RATE = 8; // rad/s ease to upright once open

export const NOTE_CONTOUR = Object.freeze([0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7]);
export const CADENCE_NOTE = 4; // last joint asks (dominant); the cadence answers
export const SURFACES: Readonly<Record<BiomeKind, string>> = Object.freeze({
    desert: 'beam',
    canyon: 'bridge',
    oasis: 'canal',
    ruins: 'lintel',
});
export const FEATURE_SALT: Readonly<Record<BiomeKind, number>> = Object.freeze({
    desert: 311,
    canyon: 353,
    oasis: 397,
    ruins: 431,
});
export const RAIL_ENTRY_HEIGHT = 1.6;
