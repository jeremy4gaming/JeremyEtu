import { forkAt } from './layout.ts';
import { skywayHeight, skywayProfileHeight } from './deck.ts';
import type { LayoutSource } from './types.ts';

// Contact is resolved by position, whatever the vertical velocity: ground (or a
// deck) rising faster than the rider is a landing, never a pass-through. The
// velocity argument is kept for call compatibility only.
export function landingRoute(
    level: LayoutSource | null | undefined,
    x: number,
    previousY: number,
    currentY: number,
    _velocity: number,
    groundHeight: number,
    {
        previousX = x,
        previousGroundHeight = groundHeight,
        skipSkywayRamp = false,
    }: { previousX?: number; previousGroundHeight?: number; skipSkywayRamp?: boolean } = {}
): 'skyway' | 'ground' | null {
    const upper = skywayHeight(level, x, groundHeight);
    // Compare both ends of the fixed step against the same rendered surface.
    // The deck is one-way (it only catches a rider who was above it). The
    // rising entry ramp can catch an airborne rider; an intentional jump
    // over the fork can opt out of that ramp without disabling later landings.
    // Flow V2: the previous end reads the unbroken deck, so a rider arriving
    // from over a deck gap still lands on its far edge (no one-step tunnel).
    if (upper !== null) {
        const previousUpper = skywayProfileHeight(level, previousX, previousGroundHeight);
        const fork = forkAt(level, x);
        if (
            fork !== null &&
            previousUpper !== null &&
            (!skipSkywayRamp || x >= fork.start + fork.ramp) &&
            previousY >= previousUpper + 0.45 &&
            currentY <= upper + 0.45
        )
            return 'skyway';
    }
    if (currentY <= groundHeight + 0.45) return 'ground';
    return null;
}

// The ramp carries riders who commit to the upper path. Only an actual jump
// before the split (Simulation: state.skipSkywayRamp) vaults over its entrance
// to keep the lower path. Since Horizons 3.0 holding means diving, so a rider
// who holds (pumps) onto the ramp takes the skyway like one who rolls in.
// Flow V2: the entrance is the first 4 u of the act's own fork (if any).
export function skywayEntrance(
    level: LayoutSource | null | undefined,
    x: number,
    riderY: number,
    groundHeight: number,
    jumping: boolean = false
) {
    if (jumping || !(x >= 0)) return false;
    const fork = forkAt(level, x);
    if (fork === null || x < fork.start || x >= fork.start + 4) return false;
    const upper = skywayHeight(level, x, groundHeight);
    return upper !== null && Math.abs(riderY - (upper + 0.45)) < 0.35;
}

export function routeDecision(
    level: LayoutSource | null | undefined,
    x: number,
    groundHeight: number,
    riderY: number,
    jumped: boolean,
    route: string = 'ground'
) {
    if (route !== 'ground') return route;
    return skywayEntrance(level, x, riderY, groundHeight, jumped) ? 'skyway' : 'ground';
}
