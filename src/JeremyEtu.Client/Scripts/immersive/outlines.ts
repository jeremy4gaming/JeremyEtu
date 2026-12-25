// The side of each vehicle, which goes to the right: a cube is 1 wide. The game gives it some depth, the portals and the
// plan of « Sous le capot » draw it as it is.
import { TURN } from '../shared/math.ts';
import type { Mode } from './gameplay.ts';

type Corner = readonly [x: number, y: number];

const SIDES = 28;

export const OUTLINES: Readonly<Record<Mode, readonly Corner[]>> = {
    Cube: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
    ],
    Ship: [
        [-0.72, 0.16],
        [-0.56, -0.3],
        [0.18, -0.4],
        [0.82, 0],
        [0.4, 0.14],
        [-0.4, 0.14],
        [-0.62, 0.42],
    ],
    Ball: Array.from({ length: SIDES }, (_, index) => {
        const angle = (index / SIDES) * TURN;
        return [Math.cos(angle) / 2, Math.sin(angle) / 2];
    }),
    Dart: [
        [0.56, 0],
        [-0.44, 0.42],
        [-0.2, 0],
        [-0.44, -0.42],
    ],
};
