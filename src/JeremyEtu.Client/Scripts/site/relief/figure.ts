// The rider of the drawing: a hooded tunic, a scarf and a board, placed from a few numbers. Units are pixels,
// y points down, and the origin is where the board touches the sand.
export interface Pose {
    /** 0 standing, 1 as low as possible (a full charge). */
    crouch: number;
    /** 0 on the sand, 1 in the air: the arms open. */
    reach: number;
    /** Angles of the scarf, from the neck to its end, in radians. */
    scarf: readonly number[];
}

export interface Figure {
    legs: string;
    tunic: string;
    arms: string;
    scarf: string;
    head: Vec;
    hair: Vec;
}

export type Vec = readonly [x: number, y: number];

const SCARF_LINK = 6;

export const n = (value: number) => String(Math.round(value * 10) / 10);
export const at = ([x, y]: Vec) => `${n(x)} ${n(y)}`;

/** Point at `length` from `from`, `angle` radians forward from the vertical. */
const up = ([x, y]: Vec, angle: number, length: number): Vec => [
    x + Math.sin(angle) * length,
    y - Math.cos(angle) * length,
];
const forward = (from: Vec, angle: number, length: number) => up(from, angle + Math.PI / 2, length);

export function drawFigure({ crouch, reach, scarf }: Pose): Figure {
    const lean = 0.14 + crouch * 0.7 + reach * 0.12;
    const hip: Vec = [-1 - crouch * 4, -14 + crouch * 5];
    const neck = up(hip, lean, 14);
    const head = up(neck, lean * 0.6, 5.5);
    const hem = up(hip, lean, -1.5);
    const shoulder = up(neck, lean, -2.5);

    let end = up(neck, lean, 0.5);
    let scarfPath = `M${at(forward(end, lean, 3))}L${at(end)}`;
    for (const angle of scarf) {
        end = [end[0] - Math.cos(angle) * SCARF_LINK, end[1] + Math.sin(angle) * SCARF_LINK];
        scarfPath += `L${at(end)}`;
    }

    return {
        legs: `M-8 -3L${at(forward(hem, lean, -3))}M8 -3L${at(forward(hem, lean, 3))}`,
        tunic:
            `M${at(forward(neck, lean, -2.4))}L${at(forward(neck, lean, 2.4))}` +
            `L${at(forward(hem, lean, 7.4))}Q${at(up(hem, lean, -2))} ${at(forward(hem, lean, -7.4))}Z`,
        arms:
            `M${at(up(shoulder, -2.2 + reach * 0.75, 11))}L${at(shoulder)}` +
            `L${at(up(shoulder, 2 - reach * 0.6 - crouch * 0.3, 11))}`,
        scarf: scarfPath,
        head,
        hair: up(head, -1.15 + lean, 5),
    };
}

/** The scarf follows the wind of the ride: each link turns a little later than the one before it. */
export function trailScarf(angles: number[], wind: number, time: number, seconds: number) {
    let ahead = wind;
    for (let link = 0; link < angles.length; link++) {
        const flutter = Math.sin(time * 11 - link * 1.1) * (0.05 + link * 0.07);
        const angle = angles[link] ?? 0;
        ahead = angle + (ahead + flutter - angle) * (1 - Math.exp((-seconds * 16) / (1 + link * 0.5)));
        angles[link] = ahead;
    }
}
