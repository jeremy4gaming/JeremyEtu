import type { Thermal } from '../../features.ts';
import type { travelProfile } from '../../world-sequence.ts';

/** How the rider has just got to the upper way, if they did. */
export type RouteEntry = 'ramp' | 'landing' | null;

// Per-step values read once at the top of step() and reused by its phases.
export interface StepFrame {
    delta: number;
    zen: boolean;
    profile: ReturnType<typeof travelProfile>;
    capBonus: number;
    slope: number;
    previousX: number;
    thermal: Thermal | null;
}
