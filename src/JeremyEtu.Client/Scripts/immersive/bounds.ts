// The boxes that the rules compare (Features/Immersive/Course.cs has the same ones).
import type { ObjectType } from './gameplay.ts';

export interface Bounds {
    left: number;
    right: number;
    bottom: number;
    top: number;
}

export const intersects = (a: Bounds, b: Bounds) =>
    a.left < b.right && a.right > b.left && a.bottom < b.top && a.top > b.bottom;

interface Placed {
    type: ObjectType;
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Spikes and saws are smaller than they look: a cube that brushes them goes on. */
export function computeBounds({ type, x, y, width, height }: Placed): Bounds {
    const bounds = { left: x, right: x + width, bottom: y, top: y + height };
    if (type === 'Spike') {
        const inset = width * 0.18;
        bounds.left += inset;
        bounds.right -= inset;
        bounds.top -= height * 0.08;
    } else if (type === 'Saw') {
        const inset = width * 0.1;
        bounds.left += inset;
        bounds.right -= inset;
        bounds.bottom += inset;
        bounds.top -= inset;
    }
    return bounds;
}
