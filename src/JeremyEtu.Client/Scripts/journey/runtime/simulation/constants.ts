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
// The first minute of Libre must feel fast for an average player, who holds in the descents and lets go somewhere near
// the crests (the 'human' robot of tests/journey/bots measures it):
//   - a run starts with some speed;
//   - « élan du calme »: over the first acts, which have no hazard, holding on sand pushes the rider toward
//     CALM_ELAN.target. Nothing above it, nor for a passive rider;
//   - « plongée »: a press too close to the ground for a clean turn, which takes about 0.78 s, would crash the landing. It
//     dives instead (gravity × DIVE_GRAVITY) and goes on holding on the sand. So does a press carried off a deck, a lip
//     or a rail (carriedDive). A tap stays a grab;
//   - the first hazards are forgiving (HAZARD.softUntil).
export const LIBRE_START_SPEED = 12; // u/s at the start of a Libre run (Voyage / Zen: 8)
export const CALM_ELAN = Object.freeze({ accel: 4, target: 22, until: 2 * ACT_LENGTH }); // u/s², u/s, u
export const DIVE_WINDOW = 0.75; // s to touchdown under which an air press is a dive
export const DIVE_GRAVITY = 1.5; // × air gravity while diving
