// Kinds of landings, and what a fall needs (wipeouts, refused jump).
import { VOYAGE_FLOW } from '../world-sequence.ts';
import { LATE_GRAB_TOLERANCE } from './tuning.ts';
import type { LandingKind } from './types.ts';

export const DIFFICULT_ALIGNMENT = 1.3;
export const WIPEOUT_DURATION = 0.8; // seconds of tumble / refused jump input
export const SPEED_FLOOR = VOYAGE_FLOW.floor; // even after a fall
const CLEAN_ALIGNMENT = 1.05; // rad from upright
const WIPEOUT_ALIGNMENT = 2.2;
const WIPEOUT_SPEED_FACTOR = 0.55;

// alignment: absolute angle from upright in [0, π].
// Widened (optional): grabs = grabs completed in the jump (a grab-only
// jump can land clean); grabRemaining = seconds of grab pose left at touchdown.
// A late grab (> LATE_GRAB_TOLERANCE) is 'difficult', never a wipeout by
// itself (over-rotation beyond WIPEOUT_ALIGNMENT still is). Two-argument calls
// are unchanged.
export function classifyLanding(turns: number, alignment: number, grabs = 0, grabRemaining = 0): LandingKind {
    if (grabRemaining > LATE_GRAB_TOLERANCE && alignment <= WIPEOUT_ALIGNMENT) return 'difficult';
    if (turns + grabs > 0 && alignment < CLEAN_ALIGNMENT) return 'clean';
    if (alignment > WIPEOUT_ALIGNMENT) return 'wipeout';
    if (alignment > DIFFICULT_ALIGNMENT) return 'difficult';
    return 'ordinary';
}

export function wipeoutSpeed(speed: number) {
    return Math.max(SPEED_FLOOR, speed * WIPEOUT_SPEED_FACTOR);
}

// Forward (negative) roll from a normalized angle in (-π, π] to the next upright pose.
export function tumbleSpan(angle: number) {
    return angle < 0 ? angle + Math.PI * 2 : angle;
}
