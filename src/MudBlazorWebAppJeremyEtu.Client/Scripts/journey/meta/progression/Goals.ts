import type { Goal, GoalContext, GoalState, GoalStep, Payload, Where } from './Types.ts';
import { required } from '../../../shared/required.ts';

type Stepper = (
    goal: Goal,
    st: GoalState,
    type: string,
    payload: Payload | null | undefined,
    context: GoalContext | null | undefined
) => boolean;

// Flow V4: `on` may be a list of event types; `eval: 'time'` tracks the run
// seconds (any event's t − the run start); a goal's `mode` restricts it to one mode.
const onType = (on: string | string[] | undefined, type: string) =>
    on === type || (Array.isArray(on) && on.includes(type));

// Trick kind for the reducer: the V3 back flip (`kind: 'flip', direction: 'back'`)
// counts as the catalogue kind 'reverse' (« Contre-salto », flag `reverse`).
export function trickKindOf(payload: Payload | null | undefined) {
    return payload?.kind === 'flip' && payload.direction === 'back' ? 'reverse' : payload?.kind;
}

export function matches(payload: Payload | null | undefined, where: Where | null | undefined) {
    if (!where) return true;
    if (!payload) return false;
    for (const key in where) {
        const condition = where[key];
        const value = payload[key];
        if (condition === null || typeof condition !== 'object') {
            if (value !== condition) return false;
        } else if (Array.isArray(condition)) {
            if (!condition.includes(value)) return false;
        } else {
            if (typeof value !== 'number' || !Number.isFinite(value)) return false;
            if (condition.min !== undefined && value < condition.min) return false;
            if (condition.max !== undefined && value > condition.max) return false;
        }
    }
    return true;
}

export function createGoalState(): GoalState {
    return { progress: 0, set: null, streak: 0, cursor: 0, t0: 0, faultX: NaN };
}

function isFault(faults: GoalStep[], type: string, payload: Payload | null | undefined) {
    for (const fault of faults) {
        if (fault.type === type && matches(payload, fault.where)) return true;
    }
    return false;
}

const stepCount: Stepper = (goal, st, type, payload) => {
    if (!onType(goal.on, type) || !matches(payload, goal.where)) return false;
    const add = goal.sum ? Number(payload?.[goal.sum]) : 1;
    if (!(add > 0)) return false;
    st.progress += add;
    return true;
};

const stepMax: Stepper = (goal, st, type, payload) => {
    if (!onType(goal.on, type) || !matches(payload, goal.where)) return false;
    const value = Number(payload?.[goal.field as string]);
    if (!(value > st.progress)) return false;
    st.progress = value;
    return true;
};

const stepDistinct: Stepper = (goal, st, type, payload, context) => {
    if (!onType(goal.on, type) || !matches(payload, goal.where)) return false;
    const value = goal.eval === 'perBiome' ? context?.levelId : payload?.[goal.field as string];
    if (value === undefined || value === null) return false;
    if (!st.set) st.set = [];
    if (st.set.includes(value)) return false;
    st.set.push(value);
    st.progress = st.set.length;
    return true;
};

const stepStreak: Stepper = (goal, st, type, payload) => {
    if (type !== goal.on) return false;
    if (!matches(payload, goal.where)) {
        st.streak = 0;
        return false;
    }
    st.streak++;
    if (st.streak <= st.progress) return false;
    st.progress = st.streak;
    return true;
};

const stepTime: Stepper = (_goal, st, _type, payload, context) => {
    const t = payload?.t;
    if (typeof t !== 'number' || !Number.isFinite(t)) return false;
    const seconds = Math.floor(t - (context?.startT ?? 0));
    if (seconds <= st.progress) return false;
    st.progress = seconds;
    return true;
};

const stepCleanDistance: Stepper = (goal, st, type, payload, context) => {
    const x = payload?.x;
    if (typeof x !== 'number' || !Number.isFinite(x)) return false;
    if (Number.isNaN(st.faultX)) st.faultX = context?.startX ?? 0;
    if (isFault(goal.faults as GoalStep[], type, payload)) {
        st.faultX = x;
        return false;
    }
    const clean = Math.floor(x - st.faultX);
    if (clean <= st.progress) return false;
    st.progress = clean;
    return true;
};

const stepSequence: Stepper = (goal, st, type, payload) => {
    const { steps, within } = goal as { steps: GoalStep[]; within: number };
    const t = typeof payload?.t === 'number' ? payload.t : 0;
    if (st.cursor > 0 && t - st.t0 > within) st.cursor = 0;
    if (st.cursor > 0) {
        const awaited = required(steps[st.cursor], 'steps[cursor]');
        if (type === awaited.type) {
            if (matches(payload, awaited.where)) {
                st.cursor++;
                if (st.cursor >= steps.length) {
                    st.cursor = 0;
                    st.progress++;
                    return true;
                }
                return false;
            }
            st.cursor = 0; // strict: the awaited step happened the wrong way
        }
    }
    const opener = required(steps[0], 'steps[0]');
    if (type === opener.type && matches(payload, opener.where)) {
        st.cursor = 1;
        st.t0 = t;
    }
    return false;
};

const STEPPERS = new Map<string, Stepper>([
    ['count', stepCount],
    ['max', stepMax],
    ['distinct', stepDistinct],
    ['perBiome', stepDistinct],
    ['streak', stepStreak],
    ['time', stepTime],
    ['cleanDistance', stepCleanDistance],
    ['sequence', stepSequence],
]);

// Advances one goal with one event. Returns true when `st.progress` changed.
export function stepGoal(
    goal: Goal,
    st: GoalState,
    type: string,
    payload: Payload | null | undefined,
    context?: GoalContext | null
) {
    const stepper = STEPPERS.get(goal.eval as string);
    return stepper ? stepper(goal, st, type, payload, context) : false;
}

export function goalTypes(goal: Goal): string[] {
    if (goal.eval === 'cleanDistance' || goal.eval === 'time' || goal.on === '*') return ['*'];
    if (goal.eval === 'sequence') return [...new Set((goal.steps as GoalStep[]).map((step) => step.type))];
    return Array.isArray(goal.on) ? [...goal.on] : [goal.on as string];
}
