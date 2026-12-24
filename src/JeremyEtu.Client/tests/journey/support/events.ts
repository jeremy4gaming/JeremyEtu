// Events for the tests: whole ones, of which each test only gives what matters to it, and those that a run sends.
import assert from 'node:assert/strict';
import type { EventFields, EventOf, EventType, RunEvent } from '../../../Scripts/journey/meta/events.ts';
import type { JourneyState } from '../../../Scripts/journey/runtime/state.ts';

const USUAL: Readonly<EventFields> = {
    landing: { kind: 'clean', route: 'ground', turns: 1, tricks: 1 },
    trick: {
        kind: 'flip',
        name: 'Salto',
        turns: 1,
        direction: 'front',
        variant: null,
        route: 'ground',
        inPassage: false,
        points: 250,
        multiplier: 1,
    },
    wipeout: { cause: null },
    'combo:bank': { points: 500, multiplier: 2, links: 3, tricks: 2 },
    'combo:lost': { points: 500, multiplier: 2, links: 3, cause: 'difficult' },
    pickup: { kind: 'guide', route: 'ground', points: 10 },
    'route:enter': { route: 'skyway', act: 1, via: 'ramp' },
    distance: { meters: 100 },
    milestone: { meters: 500, bonus: 100 },
    'act:enter': { index: 1, name: 'Passage des vents' },
    'act:end': { index: 0, skyway: false, skywayTricks: 0, highTaken: 0, lowComplete: false },
    'challenge:complete': { challengeId: 'flip3' },
    'speed:peak': { speed: 16 },
    'grind:start': { railId: 1, fromAir: true },
    'grind:joint': { railId: 1, index: 0 },
    'grind:end': { railId: 1, length: 12, cadence: false, exit: 'end' },
    'glide:start': { thermalId: 1 },
    'glide:end': { seconds: 4, distance: 80 },
    'obstacle:clear': { kind: 'rock', method: 'jump', close: false, margin: 2 },
    'obstacle:hit': { kind: 'rock' },
    'gap:clear': { gapId: 1, width: 8, close: false, margin: 4 },
    'memory:found': { chapterId: 'ch1', index: 0, memoryId: 'ch1-0' },
    'chapter:beat': { chapterId: 'ch1', beat: 'B0' },
    'chapter:end': { chapterId: 'ch1' },
    'flow:start': {},
    'flow:end': { reason: 'timeout', seconds: 8 },
    'storm:warn': { level: 1, lastChance: false },
    'storm:caught': {},
};

/** An event at `t` seconds and `x` metres of the run. */
export const happened = <T extends EventType>(type: T, fields: Partial<Omit<EventOf<T>, 'type'>> = {}) =>
    ({ ...USUAL[type], t: 0, x: 0, ...fields, type }) as unknown as EventOf<T>;

/** Fills as the run goes on. */
export function eventsOf(state: JourneyState) {
    const events: RunEvent[] = [];
    state.events.listen((event) => events.push(event));
    return events;
}

export const only = <T extends EventType>(events: readonly RunEvent[], type: T) =>
    events.filter((event): event is EventOf<T> => event.type === type);

/** Within one step, what the rider does comes first, then what it brings, then where it leads. */
const STEP_ORDER: readonly EventType[] = [
    'landing',
    'grind:start',
    'trick',
    'wipeout',
    'combo:lost',
    'route:enter',
    'grind:joint',
    'grind:end',
    'glide:start',
    'glide:end',
    'obstacle:clear',
    'obstacle:hit',
    'gap:clear',
    'pickup',
    'memory:found',
    'combo:bank',
    'speed:peak',
    'distance',
    'milestone',
    'act:end',
    'act:enter',
    'chapter:beat',
    'chapter:end',
    'flow:end',
    'flow:start',
    'storm:warn',
    'storm:caught',
];

/** A completed challenge follows what completed it, wherever that is: it has no place of its own. */
export function assertStepOrder(events: readonly RunEvent[]) {
    let previous: RunEvent | null = null;
    for (const event of events) {
        if (event.type === 'challenge:complete') continue;
        if (previous?.t === event.t)
            assert.ok(
                STEP_ORDER.indexOf(event.type) >= STEP_ORDER.indexOf(previous.type),
                `${previous.type} then ${event.type} in one step`
            );
        previous = event;
    }
}
