import { ACT_LENGTH } from '../../world-sequence.ts';
import { GRAB_MIN_AIR } from '../../features/tuning.ts';

export const TAU = Math.PI * 2;
export const CHARGE_RATE = 1.8; // share of a full charge gained per second held on the sand
export const COYOTE_TIME = 0.13; // s after leaving the sand during which a jump still counts
// Air spin while held (after AIR_SPIN_DELAY s of air). A clean triple needs
// ≈ 2.7 s of air: reachable with a pumped, perfect launch.
export const AIR_SPIN_RATE = 7.4;
export const AIR_SPIN_DELAY = GRAB_MIN_AIR; // a shorter press is a grab
export const GRAB_POSE_STRETCH = 0.55; // s of pose for a « saisie tendue » (GRAB_POSE = 0.4)
export const CLOSE_ROCK = 0.5; // u of clearance over an obstacle's top that is « au ras »
export const CLOSE_GAP = 1; // u above the far lip when crossing it, or …
export const CLOSE_GAP_LANDING = 3; // … u past the far lip at touchdown: « au ras »
// The first minute of Libre must feel
// fast for an average player (hold in the descents, release somewhere near the
// crests), measured through the real input API (tests/journey/bots 'human').
// - Libre starts with some élan instead of the old 8 u/s crawl;
// - « élan du calme »: over the hazard-free first CALM_ELAN.until u of Libre
//   (acts 0–1: the calm tier) a rider who holds on sand is pushed toward
//   CALM_ELAN.target (no effect above it, none for a passive rider, none
//   later, none in Voyage / Zen);
// - « plongée »: a press started in the air when the ground is less than
//   DIVE_WINDOW s away cannot finish a turn (a clean turn needs ≈ 0.78 s of
//   spin), so it never spins: it used to crash the landing (« Réception
//   difficile », wipeouts). Held longer than a grab tap it dives instead
//   (gravity × DIVE_GRAVITY) and keeps holding into the ground pump, like the
//   Tiny Wings dive. Taps are untouched (a grab, « trop tard » included), and
//   a press started with more air spins exactly as before. A press carried
//   from the ground into the air without a jump (rolling off a deck end or
//   gap, a chasm lip or a rail end while pumping) follows the same rule
//   (carriedDive): a low roll-off dives, a high one spins as before;
// - early hazards are forgiving (HAZARD.softUntil): see hitObstacle / fallIntoChasm.
export const LIBRE_START_SPEED = 12; // u/s at the start of a Libre run (Voyage / Zen: 8)
export const CALM_ELAN = Object.freeze({ accel: 4, target: 22, until: 2 * ACT_LENGTH }); // u/s², u/s, u
export const DIVE_WINDOW = 0.75; // s to touchdown under which an air press is a dive
export const DIVE_GRAVITY = 1.5; // × air gravity while diving
