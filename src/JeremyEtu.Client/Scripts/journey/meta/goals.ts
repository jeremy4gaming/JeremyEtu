// Goals of the missions, of the achievements and of the challenges, and how the events of a run bring them closer.
import type { EventFields, EventType, RunEvent } from './events.ts';
import { required } from '../../shared/required.ts';

/** The value itself, or any number from `min` up. */
type Wanted<V> = V | (V extends number ? { readonly min: number } : never);

/** An event, and what its fields must say for it to count. */
type Match<T extends EventType> = {
    readonly on: T;
    readonly where?: { readonly [K in keyof EventFields[T]]?: Wanted<EventFields[T][K]> };
};
export type Step = { [T in EventType]: Match<T> }[EventType];

type NumberField<T extends EventType> = {
    [K in keyof EventFields[T]]: EventFields[T][K] extends number ? K : never;
}[keyof EventFields[T]];

type MatchGoal<T extends EventType> = Match<T> &
    (
        | {
              readonly eval: 'count';
              /** Adds this field, instead of 1 each time. */
              readonly sum?: NumberField<T>;
          }
        | { readonly eval: 'max'; readonly field: NumberField<T> }
        | { readonly eval: 'distinct'; readonly field: keyof EventFields[T] }
        /** In how many landscapes it happened. */
        | { readonly eval: 'perBiome' }
        /** How many in a row: one that does not match starts again. */
        | { readonly eval: 'streak' }
    );

export type Goal = { readonly target: number } & (
    | { [T in EventType]: MatchGoal<T> }[EventType]
    /** Obstacles and chasms passed « au ras ». */
    | { readonly eval: 'closeCalls' }
    /** Seconds since the start. */
    | { readonly eval: 'time' }
    /** Metres in one go, without any of these faults. */
    | { readonly eval: 'cleanDistance'; readonly faults: readonly Step[] }
    /** One after the other, in `within` seconds. The step waited for, done the wrong way, starts again. */
    | { readonly eval: 'sequence'; readonly steps: readonly Step[]; readonly within: number }
);

/** Where a goal is measured from: the run, or the part of the Voyage that crosses one landscape. */
export interface Leg {
    levelId: string;
    startT: number;
    startX: number;
}

/** `progress` climbs to the target of the goal; the rest is what each kind has to remember. */
export interface GoalState {
    progress: number;
    /** Values already counted. */
    set: (string | number)[];
    streak: number;
    /** Sequence: the step waited for, and when the first one happened. */
    cursor: number;
    since: number;
    /** Clean distance: where it starts, the last fault or the start of the leg. */
    cleanFrom: number | null;
}

export const createGoalState = (progress = 0, set: readonly (string | number)[] = []): GoalState => ({
    progress,
    set: [...set],
    streak: 0,
    cursor: 0,
    since: 0,
    cleanFrom: null,
});

/** Tells whether the event brought the goal closer. */
export function stepGoal(goal: Goal, state: GoalState, event: RunEvent, leg: Leg) {
    const before = state.progress;
    state.progress = progressAfter(goal, state, event, leg);
    return state.progress > before;
}

function progressAfter(goal: Goal, state: GoalState, event: RunEvent, leg: Leg): number {
    const { progress } = state;
    switch (goal.eval) {
        case 'streak':
            return event.type === goal.on ? longestStreak(state, matches(event, goal)) : progress;
        case 'closeCalls':
            return 'close' in event && event.close ? progress + 1 : progress;
        case 'time':
            return Math.max(progress, Math.floor(event.t - leg.startT));
        case 'cleanDistance':
            return Math.max(progress, cleanDistance(state, event, goal.faults, leg));
        case 'sequence':
            return completesSequence(state, event, goal) ? progress + 1 : progress;
        default:
            return matches(event, goal) ? progressWith(goal, state, event, leg) : progress;
    }
}

/** The event is one of those that the goal waits for. */
function progressWith(
    goal: Extract<Goal, { eval: 'count' | 'max' | 'distinct' | 'perBiome' }>,
    state: GoalState,
    event: RunEvent,
    leg: Leg
) {
    switch (goal.eval) {
        case 'count':
            return state.progress + (goal.sum ? numberOf(event, goal.sum) : 1);
        case 'max':
            return Math.max(state.progress, numberOf(event, goal.field));
        case 'distinct':
            return countOnce(state, valueOf(event, goal.field) as string | number);
        case 'perBiome':
            return countOnce(state, leg.levelId);
    }
}

// The types of the goals only name fields that the event has.
const valueOf = (event: RunEvent, field: PropertyKey) => (event as Record<PropertyKey, unknown>)[field];
const numberOf = (event: RunEvent, field: PropertyKey) => valueOf(event, field) as number;

function matches(event: RunEvent, { on, where = {} }: Step) {
    if (event.type !== on) return false;
    return Object.entries(where).every(([field, wanted]: [string, unknown]) => {
        const value = valueOf(event, field);
        return typeof wanted === 'object' && wanted !== null
            ? (value as number) >= (wanted as { min: number }).min
            : value === wanted;
    });
}

function countOnce({ set }: GoalState, value: string | number) {
    if (!set.includes(value)) set.push(value);
    return set.length;
}

function longestStreak(state: GoalState, goesOn: boolean) {
    state.streak = goesOn ? state.streak + 1 : 0;
    return Math.max(state.progress, state.streak);
}

function cleanDistance(state: GoalState, event: RunEvent, faults: readonly Step[], leg: Leg) {
    state.cleanFrom ??= leg.startX;
    if (faults.some((fault) => matches(event, fault))) state.cleanFrom = event.x;
    return Math.floor(event.x - state.cleanFrom);
}

function completesSequence(
    state: GoalState,
    event: RunEvent,
    { steps, within }: { steps: readonly Step[]; within: number }
) {
    if (event.t - state.since > within) state.cursor = 0;
    if (state.cursor > 0) {
        const awaited = required(steps[state.cursor], 'awaited step');
        if (matches(event, awaited)) {
            state.cursor = (state.cursor + 1) % steps.length;
            return state.cursor === 0;
        }
        if (event.type === awaited.on) state.cursor = 0;
    }
    if (matches(event, required(steps[0], 'first step'))) {
        state.cursor = 1;
        state.since = event.t;
    }
    return false;
}
