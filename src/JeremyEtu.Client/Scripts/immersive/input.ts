// When the player wants to jump. Presses are placed on the steps of the run, not on the images of the screen: the
// same presses give the same jumps at 30 and at 240 images per second.
import { STEP } from './gameplay.ts';

/** A press a little too early still counts: the jump waits for the landing. */
const EARLY_STEPS = 0.1 / STEP;

export interface JumpInput {
    pressedAt: number;
    /** As long as the key is held, the cube jumps again each time it lands. */
    releasedAt: number;
    /** The last press has already made its jump. */
    used: boolean;
}

export const createJumpInput = (): JumpInput => ({ pressedAt: Number.POSITIVE_INFINITY, releasedAt: 0, used: true });

export function press(input: JumpInput, step: number) {
    input.pressedAt = step;
    input.releasedAt = Number.POSITIVE_INFINITY;
    input.used = false;
}

export function release(input: JumpInput, step: number) {
    input.releasedAt = step;
}

export const wantsJump = ({ pressedAt, releasedAt, used }: JumpInput, step: number) =>
    step >= pressedAt && (step < releasedAt || (!used && step - pressedAt <= EARLY_STEPS));

export function jumped(input: JumpInput) {
    input.used = true;
}
