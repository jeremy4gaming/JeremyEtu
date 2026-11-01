// Évaluation des défis : correspondance des charges utiles, événements du bus et objectifs continus.
import { advance } from './Run.ts';
import type {
    ChallengePayload,
    ChallengeRun,
    ChallengeSample,
    CountGoal,
    SequenceGoal,
    TickGoal,
    Where,
} from './Types.ts';

export function matches(payload: ChallengePayload | null | undefined, where: Where | null | undefined) {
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

const onType = (on: string | string[] | undefined, type: string) =>
    on === type || (Array.isArray(on) && on.includes(type));
function countEvent(run: ChallengeRun, index: number, shape: CountGoal, type: string, payload?: ChallengePayload) {
    if (!onType(shape.on, type) || !matches(payload, shape.where)) return 0;
    const add = shape.sum ? Number(payload?.[shape.sum]) : 1;
    if (!(add > 0)) return 0;
    return advance(run, index, run.goals[index].value + add);
}

function sequenceEvent(
    run: ChallengeRun,
    index: number,
    shape: SequenceGoal,
    type: string,
    payload?: ChallengePayload
) {
    const goal = run.goals[index];
    const steps = shape.steps;
    const t = typeof payload?.t === 'number' ? payload.t : 0;
    if (goal.cursor > 0 && t - goal.t0 > shape.within) goal.cursor = 0;
    if (goal.cursor > 0 && type === steps[goal.cursor].type) {
        if (matches(payload, steps[goal.cursor].where)) {
            goal.cursor++;
            if (goal.cursor >= steps.length) {
                goal.cursor = 0;
                return advance(run, index, goal.value + 1);
            }
            return 0;
        }
        goal.cursor = 0;
    }
    if (type === steps[0].type && matches(payload, steps[0].where)) {
        goal.cursor = 1;
        goal.t0 = t;
    }
    return 0;
}

// One bus event. Returns a bitmask of the challenges completed by it (0 = none). No allocation.
export function challengeEvent(run: ChallengeRun | null | undefined, type: string, payload?: ChallengePayload) {
    if (!run || run.allDone) return 0;
    if (type === 'wipeout') {
        const x = payload?.x;
        run.faultX = typeof x === 'number' && Number.isFinite(x) ? x : run.faultX;
    }
    let completed = 0;
    for (let i = 0; i < run.goals.length; i++) {
        if (run.items[i].done) continue;
        const shape = run.goals[i].def.goal;
        if (shape.tick) continue;
        completed |=
            shape.eval === 'sequence'
                ? sequenceEvent(run, i, shape, type, payload)
                : countEvent(run, i, shape, type, payload);
    }
    return completed;
}

// Continuous goals, once per simulation step. `sample` is duck-typed on the
// runtime state: runSeconds, x, speed, score, runStats.perfects. No allocation.
function tickValue(run: ChallengeRun, tick: TickGoal['tick'], sample: ChallengeSample) {
    switch (tick) {
        case 'time':
            return Number(sample.runSeconds) || 0;
        case 'speed':
            return Number(sample.speed) || 0;
        case 'clean':
            return (Number(sample.x) || 0) - run.faultX;
        case 'score':
            return Number(sample.score) || 0;
        case 'perfects':
            return Number(sample.runStats?.perfects) || 0;
        default:
            return 0;
    }
}

export function challengeTick(run: ChallengeRun | null | undefined, sample: ChallengeSample | null | undefined) {
    if (!run || run.allDone || !sample) return 0;
    let completed = 0;
    for (let i = 0; i < run.goals.length; i++) {
        if (run.items[i].done) continue;
        const tick = run.goals[i].def.goal.tick;
        if (!tick) continue;
        completed |= advance(run, i, tickValue(run, tick, sample));
    }
    return completed;
}
