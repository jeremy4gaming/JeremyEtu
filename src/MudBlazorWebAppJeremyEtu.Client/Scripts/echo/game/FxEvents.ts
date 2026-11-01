// Maps simulation events and the player's continuous state to particles. Pure: it only calls the
// particle system it is given (no DOM, no Three.js), so it runs in tests and never allocates per frame
// except for the few small option objects of an actual event.
//
//   fxForEvent(event, player, particles, { reduced, theme })  -> number of particles spawned (0 = event has no effect)
//   fxContinuous(player, state, particles, dt, { reduced, view })   run dust, wall-run streaks, glide trail, charge gather,
//                                                              pound streaks, speed lines, themed ambient motes
//   FX_EVENTS, THEME_FX                                        what is handled, and the per-world tints
//
// Rules of the look: every event has ONE focal piece (a star, a ring, a glow) and a few supporting
// particles; warm gold / cream mean reward and impact, mint means the player's own energy, coral means
// harm, cool white-blue means a deflection. Reduced motion: fewer, slower, no flicker or flutter, but
// the focal piece is always drawn so the feedback is never lost.
//
// The handlers live in ./fxevents/, grouped in the same order as the event list they serve.
import { BOSS_HANDLERS } from './fxevents/Boss.ts';
import { COLLECT_HANDLERS } from './fxevents/Collect.ts';
import { IMPACT_HANDLERS } from './fxevents/Impact.ts';
import { LEVEL_HANDLERS } from './fxevents/Level.ts';
import { MOVEMENT_HANDLERS } from './fxevents/Movement.ts';
import { THEME_FX } from './fxevents/Palette.ts';
import { context } from './fxevents/Primitives.ts';
import type { FxEvent, FxEventInput, FxHandler, FxPlayer, ParticleSink } from './fxevents/Types.ts';

export { THEME_FX };
export { fxContinuous } from './fxevents/Continuous.ts';
export type {
    FxEvent,
    FxEventInput,
    FxPlayer,
    FxView,
    ParticleSink,
    Rgb,
    SpawnOptions,
    ThemeFx,
} from './fxevents/Types.ts';

// Order matters: FX_EVENTS lists the keys of this object.
const HANDLERS: Record<string, FxHandler> = {
    ...MOVEMENT_HANDLERS,
    ...COLLECT_HANDLERS,
    ...IMPACT_HANDLERS,
    ...BOSS_HANDLERS,
    ...LEVEL_HANDLERS,
};

export const FX_EVENTS = Object.freeze(Object.keys(HANDLERS));
// Events that only matter when they sit on the player: they need the player's position.
const NEEDS_PLAYER = new Set([
    'land',
    'jump',
    'wall-jump',
    'wall-vault',
    'wall-run',
    'pickup',
    'memory',
    'charged',
    'attack',
    'heavy',
    'pound',
    'hurt',
    'checkpoint',
    'respawn',
    'timing',
    'portal',
    'finish',
]);

const POSITION_FROM_PLAYER = new Set(['pound-land', 'cage-open']);

export function fxForEvent(
    event: FxEventInput | null | undefined,
    player: FxPlayer | null | undefined,
    particles: ParticleSink,
    { reduced = false, theme = 'jardins' }: { reduced?: boolean; theme?: string | undefined } = {}
): number {
    const handler = event && HANDLERS[event.type];
    if (
        !handler ||
        (!player &&
            (NEEDS_PLAYER.has(event.type) ||
                (POSITION_FROM_PLAYER.has(event.type) && (event.x === undefined || event.y === undefined))))
    )
        return 0;
    context.m = reduced ? 0.4 : 1;
    context.v = reduced ? 0.7 : 1;
    context.calm = reduced;
    context.theme = THEME_FX[theme] ?? THEME_FX.jardins;
    const before = particles.spawned;
    // Events without x / y are player-anchored (NEEDS_PLAYER, POSITION_FROM_PLAYER): their handlers read the player or fall back to it.
    handler(event as FxEvent, player as FxPlayer, particles);
    return particles.spawned - before;
}
