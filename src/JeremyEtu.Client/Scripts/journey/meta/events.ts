// What happens during a run. The simulation tells it (runtime/simulation/events.ts); the challenges of the run, the
// progression, the sound, the effects and the story listen.
import type { ComboLossCause, FallCause, LandingKind } from '../combo.ts';
import type { TrackRoute } from '../run-mode.ts';

/** What each event says, besides when and where. */
export interface EventFields {
    landing: { kind: LandingKind; route: TrackRoute; turns: number; tricks: number };
    /** Each scored trick. A back flip is a `flip` whose direction is `back`: the goals count its turns alike. */
    trick: {
        kind: 'flip' | 'grab' | 'grind' | 'cadence';
        name: string;
        turns: number;
        direction: 'front' | 'back' | null;
        /** A grab at the top of the jump, held longer. */
        variant: 'stretch' | null;
        route: TrackRoute;
        /** Over the fork of the act, whichever line is taken. */
        inPassage: boolean;
        points: number;
        multiplier: number;
    };
    wipeout: { cause: FallCause | null };
    'combo:bank': { points: number; multiplier: number; links: number; tricks: number };
    'combo:lost': { points: number; multiplier: number; links: number; cause: ComboLossCause };
    pickup: { kind: 'high' | 'low' | 'guide' | 'level'; route: TrackRoute; points: number };
    'route:enter': { route: TrackRoute; act: number; via: 'ramp' | 'landing' | 'keptLow' };
    /** Every 100 m. */
    distance: { meters: number };
    /** Every 500 m. */
    milestone: { meters: number; bonus: number };
    'act:enter': { index: number; name: string };
    /** Only the acts with a fork: the others leave no choice of line. */
    'act:end': { index: number; skyway: boolean; skywayTricks: number; highTaken: number; lowComplete: boolean };
    /** One of the three of a run of Libre. */
    'challenge:complete': { challengeId: string };
    'speed:peak': { speed: number };
    'grind:start': { railId: number; fromAir: boolean };
    'grind:joint': { railId: number; index: number };
    'grind:end': { railId: number; length: number; cadence: boolean; exit: 'end' | 'hop' };
    'glide:start': { thermalId: number };
    'glide:end': { seconds: number; distance: number };
    /** `close`: « au ras », with `margin` left above the top. */
    'obstacle:clear': { kind: 'rock' | 'pillar'; method: 'jump' | 'glide'; close: boolean; margin: number };
    'obstacle:hit': { kind: 'rock' | 'pillar' };
    'gap:clear': { gapId: number; width: number; close: boolean; margin: number };
    'memory:found': { chapterId: string; index: number; memoryId: string };
    'chapter:beat': { chapterId: string; beat: string };
    'chapter:end': { chapterId: string };
    'flow:start': Record<never, never>;
    'flow:end': { reason: 'timeout' | 'wipeout'; seconds: number };
    /** Level 0 when the storm falls back. */
    'storm:warn': { level: number; lastChance: boolean };
    'storm:caught': Record<never, never>;
}

export type EventType = keyof EventFields;

/** An event before it is dated. */
export type Happening = { [T in EventType]: { type: T } & EventFields[T] }[EventType];

/** `t` in seconds of the run, `x` in metres. */
export type RunEvent = Happening & { t: number; x: number };
export type EventOf<T extends EventType> = Extract<RunEvent, { type: T }>;

/** Everyone hears every event, in the order they came to listen. One that fails stops neither the run nor the others. */
export function createEventBus() {
    const listeners = new Set<(event: RunEvent) => void>();
    return {
        /** Returns what stops it. */
        listen(listener: (event: RunEvent) => void) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        emit(event: RunEvent) {
            for (const listener of listeners) {
                try {
                    listener(event);
                } catch (error) {
                    queueMicrotask(() => {
                        throw error;
                    });
                }
            }
        },
    };
}
