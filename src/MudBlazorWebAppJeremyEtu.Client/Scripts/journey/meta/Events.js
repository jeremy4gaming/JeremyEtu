// @ts-check
// Horizons 2.0 gameplay event bus (H2-008). Tiny, synchronous, deterministic.
//
// - `emit` allocates nothing beyond the caller's payload: listener lists are
//   copy-on-write arrays (allocation happens in `on`/`off`, never in `emit`).
// - Fixed ordering: listeners of `type` in subscription order, then `'*'`
//   listeners in subscription order. Nested emits run depth-first, immediately.
// - Safe mutation during emit: a listener removed during an emit is not called
//   afterwards in that emit; a listener added during an emit is first called on
//   the next emit.
// - A throwing listener never breaks the emitter (Simulation `step`): errors go
//   to `onError` and the remaining listeners still run.
// Intended owner at runtime: `state.events = createEventBus()` (State.js, R2).

export const EVENTS_VERSION = 1;
export const ANY = '*';
export const MAX_EMIT_DEPTH = 8;

/** Event-specific payload: the shape depends on the event type (see EVENT_CONTRACT). */
/** @typedef {unknown} EventPayload */
/** @typedef {(payload: EventPayload, type: string) => void} EventListener */
/** @typedef {{ fn: EventListener, active: boolean }} ListenerRecord */
/** @typedef {{ fields: readonly string[], flag?: string, optional?: readonly string[] }} EventContractEntry */

// Event names (contract v1). Simulation emits, Progression/Hud/Audio consume.
export const EVENT = Object.freeze({
    RUN_START: 'run:start',
    RUN_PAUSE: 'run:pause',
    RUN_RESUME: 'run:resume',
    RUN_END: 'run:end',
    LANDING: 'landing',
    TRICK: 'trick',
    WIPEOUT: 'wipeout',
    COMBO_BANK: 'combo:bank',
    COMBO_LOST: 'combo:lost',
    PICKUP: 'pickup',
    ROUTE_ENTER: 'route:enter',
    DISTANCE: 'distance',
    ACT_END: 'act:end',
    ACT_ENTER: 'act:enter',
    MILESTONE: 'milestone',
    MASTERY_COMPLETE: 'mastery:complete',
    SPEED_PEAK: 'speed:peak',
    GRIND_START: 'grind:start',
    GRIND_JOINT: 'grind:joint',
    GRIND_END: 'grind:end',
    GLIDE_START: 'glide:start',
    GLIDE_END: 'glide:end',
    OBSTACLE_CLEAR: 'obstacle:clear',
    OBSTACLE_HIT: 'obstacle:hit',
    MEMORY_FOUND: 'memory:found',
    CHAPTER_BEAT: 'chapter:beat',
    CHAPTER_END: 'chapter:end',
    // Horizons 3.0 Flow V3 (GameplayAgent): Flow mode, the Libre storm, chasms cleared.
    GAP_CLEAR: 'gap:clear',
    FLOW_START: 'flow:start',
    FLOW_END: 'flow:end',
    STORM_WARN: 'storm:warn',
    STORM_CAUGHT: 'storm:caught'
});

// Required payload fields per event, on top of COMMON_FIELDS. `flag` marks
// events that only exist once the mechanic's feature flag ships. `optional`
// (Flow V4, documentation + goal checks only; validateEvent ignores it): fields
// some emits add — trick direction/name/variant (V3), obstacle:clear close /
// margin (V3), wipeout cause (V2), mastery:complete challengeId (V4 run challenge).
export const COMMON_FIELDS = Object.freeze(['t', 'x']);
export const EVENT_CONTRACT = Object.freeze({
    'run:start': Object.freeze({ fields: ['mode', 'levelId', 'chapterId'] }),
    'run:pause': Object.freeze({ fields: [] }),
    'run:resume': Object.freeze({ fields: [] }),
    'run:end': Object.freeze({ fields: ['reason', 'distance', 'score', 'coins', 'seconds', 'mastery', 'bestBank'] }),
    landing: Object.freeze({ fields: ['kind', 'route', 'turns', 'tricks', 'airTime', 'enteredSkyway'] }),
    trick: Object.freeze({ fields: ['kind', 'turns', 'route', 'inPassage', 'points', 'multiplier'],
        optional: Object.freeze(['direction', 'name', 'variant']) }),
    wipeout: Object.freeze({ fields: ['lost'], optional: Object.freeze(['cause']) }),
    'combo:bank': Object.freeze({ fields: ['points', 'multiplier', 'links', 'tricks', 'final'] }),
    'combo:lost': Object.freeze({ fields: ['points', 'multiplier', 'links', 'cause'] }),
    pickup: Object.freeze({ fields: ['kind', 'route', 'points', 'inChain', 'act'] }),
    'route:enter': Object.freeze({ fields: ['route', 'act', 'via'] }),
    distance: Object.freeze({ fields: ['meters'] }),
    'act:end': Object.freeze({ fields: ['index', 'skyway', 'skywayTricks', 'highTaken', 'highTotal', 'lowTaken', 'lowTotal', 'lowComplete'] }),
    'act:enter': Object.freeze({ fields: ['index', 'name', 'variant'] }),
    milestone: Object.freeze({ fields: ['meters', 'bonus'] }),
    'mastery:complete': Object.freeze({ fields: ['flag', 'bonus'], optional: Object.freeze(['challengeId']) }),
    'speed:peak': Object.freeze({ fields: ['speed'] }),
    'grind:start': Object.freeze({ fields: ['railId', 'surface', 'fromAir'], flag: 'grind' }),
    'grind:joint': Object.freeze({ fields: ['railId', 'index'], flag: 'grind' }),
    'grind:end': Object.freeze({ fields: ['railId', 'surface', 'length', 'cadence', 'exit'], flag: 'grind' }),
    'glide:start': Object.freeze({ fields: ['thermalId'], flag: 'glide' }),
    'glide:end': Object.freeze({ fields: ['seconds', 'distance'], flag: 'glide' }),
    'obstacle:clear': Object.freeze({ fields: ['kind', 'method'], flag: 'obstacles', optional: Object.freeze(['close', 'margin']) }),
    'obstacle:hit': Object.freeze({ fields: ['kind'], flag: 'obstacles' }),
    'memory:found': Object.freeze({ fields: ['chapterId', 'index', 'memoryId'], flag: 'voyage' }),
    'chapter:beat': Object.freeze({ fields: ['chapterId', 'beat'], flag: 'voyage' }),
    'chapter:end': Object.freeze({ fields: ['chapterId', 'memories', 'seconds'], flag: 'voyage' }),
    // Flow V3. gap:clear: a chasm flown over (close = « au ras »). flow:start
    // (trigger 'gauge' | 'combo') / flow:end (reason 'timeout' | 'wipeout',
    // seconds of that Flow): Libre and Voyage, never Zen. storm:warn (level
    // 0 calm | 1 | 2, gap u, danger 0..1, lastChance) / storm:caught (seconds,
    // distance; the run then ends with reason 'storm'): Libre only.
    'gap:clear': Object.freeze({ fields: ['gapId', 'width', 'close', 'margin'] }),
    'flow:start': Object.freeze({ fields: ['level', 'trigger', 'count', 'multiplier'] }),
    'flow:end': Object.freeze({ fields: ['reason', 'seconds', 'count'] }),
    'storm:warn': Object.freeze({ fields: ['level', 'gap', 'danger', 'lastChance'] }),
    'storm:caught': Object.freeze({ fields: ['seconds', 'distance'] })
});

// Canonical order of events inside one fixed step (Simulation contract).
export const STEP_ORDER = Object.freeze([
    'landing', 'grind:start', 'trick', 'wipeout', 'combo:lost', 'route:enter', 'grind:joint', 'grind:end',
    'glide:start', 'glide:end', 'obstacle:clear', 'obstacle:hit', 'gap:clear', 'pickup', 'memory:found', 'mastery:complete',
    'combo:bank', 'speed:peak', 'distance', 'milestone', 'act:end', 'act:enter', 'chapter:beat', 'chapter:end',
    'flow:end', 'flow:start', 'storm:warn', 'storm:caught'
]);

// Dev/test helper: returns null when the payload satisfies the contract,
// otherwise a short error string. Never called on the hot path.
/**
 * @param {string} type
 * @param {unknown} payload
 * @returns {string | null}
 */
export function validateEvent(type, payload) {
    const contract = /** @type {Readonly<Record<string, EventContractEntry | undefined>>} */ (EVENT_CONTRACT)[type];
    if (!contract) return `unknown event ${type}`;
    if (!payload || typeof payload !== 'object') return `${type}: payload must be an object`;
    const record = /** @type {Record<string, unknown>} */ (payload);
    for (const field of COMMON_FIELDS) {
        const value = record[field];
        if (typeof value !== 'number' || !Number.isFinite(value)) return `${type}: ${field} must be a finite number`;
    }
    for (const field of contract.fields) if (!(field in payload)) return `${type}: missing ${field}`;
    return null;
}

/**
 * @param {unknown} error
 * @param {string} type
 */
function defaultOnError(error, type) {
    if (typeof console !== 'undefined') console.error(`[events] listener for ${type} failed`, error);
}

/** @param {{ onError?: (error: unknown, type: string) => void }} [options] */
export function createEventBus({ onError = defaultOnError } = {}) {
    /** @type {Map<string, ListenerRecord[]>} */
    const lists = new Map();   // type -> frozen-by-convention array of { fn, active }
    let depth = 0;

    /**
     * @param {string} type
     * @param {ListenerRecord} record
     */
    function remove(type, record) {
        if (!record.active) return false;
        record.active = false;
        const current = lists.get(type);
        if (!current) return true;
        const next = current.filter(entry => entry !== record);
        if (next.length) lists.set(type, next);
        else lists.delete(type);
        return true;
    }

    /**
     * @param {string} type
     * @param {EventListener} fn
     */
    function on(type, fn) {
        if (typeof type !== 'string' || !type) throw new TypeError('event type must be a non-empty string');
        if (typeof fn !== 'function') throw new TypeError('listener must be a function');
        const record = { fn, active: true };
        const current = lists.get(type);
        lists.set(type, current ? [...current, record] : [record]);
        return () => remove(type, record);
    }

    /**
     * @param {string} type
     * @param {EventListener} fn
     */
    function once(type, fn) {
        const off = on(type, (payload, eventType) => {
            off();
            fn(payload, eventType);
        });
        return off;
    }

    /**
     * @param {readonly ListenerRecord[]} list
     * @param {EventPayload} payload
     * @param {string} type
     */
    function deliver(list, payload, type) {
        let delivered = 0;
        for (let i = 0; i < list.length; i++) {
            const record = list[i];
            if (!record.active) continue;
            delivered++;
            try { record.fn(payload, type); } catch (error) { onError(error, type); }
        }
        return delivered;
    }

    // Returns the number of listeners called.
    /**
     * @param {string} type
     * @param {EventPayload} [payload]
     */
    function emit(type, payload) {
        if (type === ANY) return 0;
        if (depth >= MAX_EMIT_DEPTH) {
            onError(new Error(`event re-entry deeper than ${MAX_EMIT_DEPTH} (${type})`), type);
            return 0;
        }
        const direct = lists.get(type);
        const any = lists.get(ANY);
        if (!direct && !any) return 0;
        depth++;
        try {
            return (direct ? deliver(direct, payload, type) : 0) + (any ? deliver(any, payload, type) : 0);
        } finally {
            depth--;
        }
    }

    function clear() {
        for (const list of lists.values()) for (const record of list) record.active = false;
        lists.clear();
    }

    /** @param {string} [type] */
    function listenerCount(type) {
        if (type === undefined) {
            let total = 0;
            for (const list of lists.values()) total += list.length;
            return total;
        }
        return lists.get(type)?.length ?? 0;
    }

    return { on, once, emit, clear, listenerCount, version: EVENTS_VERSION };
}

// Debug recorder for `/journey?debug`: keeps the last `capacity` events in a
// preallocated ring (no allocation per event). `entries()` allocates (debug only).
/**
 * @param {{ on: (type: string, fn: EventListener) => () => boolean }} bus
 * @param {number} [capacity]
 */
export function createEventRecorder(bus, capacity = 50) {
    const size = Math.max(1, Math.floor(capacity));
    /** @type {(string | null)[]} */
    const types = new Array(size).fill(null);
    /** @type {EventPayload[]} */
    const payloads = new Array(size).fill(null);
    let head = 0, count = 0, total = 0;
    const off = bus.on(ANY, (payload, type) => {
        types[head] = type;
        payloads[head] = payload;
        head = (head + 1) % size;
        if (count < size) count++;
        total++;
    });
    return {
        entries() {
            /** @type {{ type: string | null, payload: EventPayload }[]} */
            const out = [];
            const start = (head - count + size) % size;
            for (let i = 0; i < count; i++) {
                const index = (start + i) % size;
                out.push({ type: types[index], payload: payloads[index] });
            }
            return out;
        },
        total: () => total,
        clear() { head = 0; count = 0; types.fill(null); payloads.fill(null); },
        dispose() { off(); types.fill(null); payloads.fill(null); count = 0; }
    };
}
