// Rig constants mirrored from tools/build_journey_assets.py (rider()).
export const SHOULDER_X = 0.225;
export const SHOULDER_Y = 0.79;
export const GRIP_X = 0.1225; // glove centre relative to the RightArm pivot (mirror for LeftArm)
export const GRIP_Y = -0.6;
export const GRIP_LENGTH = Math.hypot(GRIP_X, GRIP_Y);
export const GRIP_ANGLE_RIGHT = Math.atan2(GRIP_Y, GRIP_X);
export const GRIP_ANGLE_LEFT = Math.atan2(GRIP_Y, -GRIP_X);
export const WING_SPAN = 1.18; // authored grip-to-grip distance of HandWing
export const WING_RAISE = 2.3; // arm angle (rad) holding the wing overhead
export const WING_FOLD_TILT = 0.5; // furled bundle leans back while unfolding
/** Of the model, once in the game. */
export const RIDER_SCALE = 1.6;
/** Turned towards the road, between its profile and the player. */
export const BODY_TURN = 0.5;
/** The legs go from the hip to the board: folded or stretched by what is between them. */
export const HIP_Y = 0.3;
export const FOOT_Y = -0.4;
export const LEG_RANGE = [0.42, 1.12] as const;
// Grab: tuck the board up, crouch, the grabbing glove reaches the board edge and
// the board tilts ~20 deg toward it; the free arm balances. Hands alternate.
export const GRAB_TILT = 0.35;
export const GRAB_TUCK = 0.08;
export const GRAB_CROUCH = 0.1;
// Lean per hand: forward for the nose grab, back for the tail grab (the airborne
// board already pitches nose-up), which keeps both reaches near arm length.
export const GRAB_LEAN_NOSE = -0.12;
export const GRAB_LEAN_TAIL = 0.3;
export const GRAB_EDGE_X = 0.72; // board-local grab point (edge, glove centre above the rail)
export const GRAB_EDGE_Y = -0.3;
export const GRAB_FREE_ARM = 1.35;
// Trick poses (setTrick). The rider stands sideways on the board
// facing the camera, so every pose reads in the chest plane:
//  - tuck « Salto »: a compact ball. Deep crouch, legs and board pulled up, the
//    torso leaning into the front spin, hands in to the knees.
//  - layout « Salto arrière »: open. The torso leans back, the arms spread level,
//    the legs extend and the board noses up a little.
//  - stretch « Saisie tendue »: the grab without its crouch. Legs and board are
//    pushed out and tweaked further, the body counter-leans and the free arm reaches high.
export const TUCK_CROUCH = 0.15,
    TUCK_PULL = 0.17,
    TUCK_LEAN = -0.2,
    TUCK_ARM = 0.55;
export const LAYOUT_LEAN = 0.22,
    LAYOUT_ARM = 1.55,
    LAYOUT_BOARD = -0.12,
    LAYOUT_RISE = 0.05;
export const STRETCH_TILT = 1.1,
    STRETCH_DROP = 0.07,
    STRETCH_LEAN = 0.2,
    STRETCH_FREE_ARM = 2.45;

export const BOARD_SHADE = 0.78; // darker deck separates the rider from the sand
export const OUTFIT_MATERIAL = 'woven coat'; // coat + hood, sleeves, trousers (not the wing canopy)
// The scarf is the line one follows: a glow of its own colour keeps it legible at night, in mist and at dusk.
export const SCARF_GLOW = 0.22;
