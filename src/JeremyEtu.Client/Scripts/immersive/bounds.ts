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

/** What hurts is smaller than it looks: a cube that brushes it goes on. */
export function computeBounds({ type, x, y, width, height }: Placed): Bounds {
    const bounds = { left: x, right: x + width, bottom: y, top: y + height };
    switch (type) {
        case 'Spike':
        case 'Stalactite':
            // A row of spikes is as wide as it has spikes.
            bounds.left += height * 0.3;
            bounds.right -= height * 0.3;
            if (type === 'Spike') bounds.top -= height * 0.3;
            else bounds.bottom += height * 0.3;
            break;
        case 'Saw':
            bounds.left += width * 0.15;
            bounds.right -= width * 0.15;
            bounds.bottom += width * 0.15;
            bounds.top -= width * 0.15;
            break;
        case 'SpeedPortal':
        case 'SizePortal':
        case 'GravityPortal':
        case 'CubePortal':
        case 'ShipPortal':
        case 'BallPortal':
        case 'DartPortal':
        case 'SaucerPortal':
        case 'BoltPortal':
            // Nobody goes over a portal, or under it: past its middle, a run is what the course says.
            bounds.left = bounds.right = x + width / 2;
            bounds.bottom = Number.NEGATIVE_INFINITY;
            bounds.top = Number.POSITIVE_INFINITY;
            break;
    }
    return bounds;
}
