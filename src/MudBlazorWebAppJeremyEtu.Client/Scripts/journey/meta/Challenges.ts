// Horizons 3.0 Flow V4 — run challenges (« défis de course », Libre only). Pure:
// frozen pool, a deterministic draw per run seed, and a tiny evaluator driven by
// the event bus (Simulation's emit) plus a per-step tick for continuous goals
// (time survived, speed, clean distance, score, perfect launches).
//
// They replace the three fixed mastery goals in Libre. The runtime keeps the
// legacy channel: slot i done = bit (1 << i) of `state.mastery`, and
// `mastery:complete {flag, bonus, challengeId}` is emitted, so M08 / A10 and the
// HUD dots keep working. Voyage keeps its legacy mastery; Zen has none.
//
// Draw: 3 challenges from the pool, seeded by the run seed; the player level
// sets the highest tier (Catalog tierForLevel: 1, 3, 7, 12), the level's
// difficulty (1..5) leans the weights toward it; slot 0 always comes from the
// highest tier; the 3 types are distinct and one family (air / flow / hazard /
// endurance) never takes all three. Targets were tuned on the V3 bots
// (progression.md « Benchmark »).
import { featuresAllow, tierForLevel } from './Catalog.ts';

export type Condition = string | number | boolean | null | unknown[] | { min?: number; max?: number };
export type Where = Record<string, Condition>;
export interface SequenceStep {
    type: string;
    where?: Where;
}
export interface CountGoal {
    on: string | string[];
    where?: Where;
    eval: 'count';
    sum?: string;
    target: number;
    tick?: undefined;
    steps?: undefined;
    within?: undefined;
}
export interface SequenceGoal {
    eval: 'sequence';
    steps: SequenceStep[];
    within: number;
    target: number;
    tick?: undefined;
    on?: undefined;
    where?: undefined;
    sum?: undefined;
}
export interface TickGoal {
    tick: 'time' | 'speed' | 'clean' | 'score' | 'perfects';
    target: number;
    eval?: undefined;
    on?: undefined;
    where?: undefined;
    sum?: undefined;
    steps?: undefined;
    within?: undefined;
}
export interface ChallengeDef {
    id: string;
    type: string;
    tier: number;
    label: string;
    requires?: string[];
    goal: CountGoal | SequenceGoal | TickGoal;
}
export interface ChallengeItem {
    id: string;
    label: string;
    type: string;
    tier: number;
    progress: number;
    target: number;
    done: boolean;
    bonus: number;
    unit: string;
}
export interface ChallengeGoalState {
    def: ChallengeDef;
    value: number;
    cursor: number;
    t0: number;
}
export interface ChallengeRun {
    items: ChallengeItem[];
    goals: ChallengeGoalState[];
    done: number;
    allDone: boolean;
    setBonus: number;
    faultX: number;
    version: number;
}
export interface ChallengePayload {
    x?: number;
    t?: number;
    [key: string]: unknown;
}
export interface ChallengeSample {
    runSeconds?: number;
    speed?: number;
    x?: number;
    score?: number;
    runStats?: { perfects?: number };
}

function deepFreeze<T>(value: T): T {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
    }
    return value;
}

export const CHALLENGE_COUNT = 3;
// In-run score bonus per challenge tier (never scaled by Flow) and the set bonus ratio.
const CHALLENGE_BONUS: Readonly<Record<number, number>> = deepFreeze<Record<number, number>>({
    1: 400,
    2: 1000,
    3: 3000,
    4: 8000,
});
const CHALLENGE_SET_RATIO = 0.5;
export const CHALLENGE_FAMILIES: Readonly<Record<string, string>> = deepFreeze<Record<string, string>>({
    flip: 'air',
    back: 'air',
    tricks: 'air',
    grab: 'air',
    grind: 'air',
    flow: 'flow',
    speed: 'flow',
    perfect: 'flow',
    combo: 'flow',
    chasm: 'hazard',
    close: 'hazard',
    hazard: 'hazard',
    survive: 'endurance',
    clean: 'endurance',
    score: 'endurance',
});
const FAMILY_LIMIT = 2;

const FLIP = { kind: 'flip' };
// Goal shapes: event goals { on (type | [types]), where, eval: 'count', sum?, target }
// or { eval: 'sequence', steps, within }; tick goals { tick: 'time' | 'speed' |
// 'clean' | 'score' | 'perfects', target }.
export const CHALLENGES: ReadonlyArray<ChallengeDef> = deepFreeze<ChallengeDef[]>([
    // air — flips (front or back), back flips, trick volume, grabs, rails
    {
        id: 'C01',
        type: 'flip',
        tier: 1,
        label: 'Réussis 3 saltos',
        goal: { on: 'trick', where: FLIP, eval: 'count', target: 3 },
    },
    {
        id: 'C02',
        type: 'flip',
        tier: 2,
        label: 'Réussis un double salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C03',
        type: 'flip',
        tier: 3,
        label: 'Réussis un triple salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C04',
        type: 'flip',
        tier: 4,
        label: 'Réussis 3 triples saltos',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 3 },
    },
    {
        id: 'C05',
        type: 'back',
        tier: 1,
        label: 'Réussis un salto arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 1 },
    },
    {
        id: 'C06',
        type: 'back',
        tier: 2,
        label: 'Réussis 4 saltos arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 4 },
    },
    {
        id: 'C07',
        type: 'back',
        tier: 3,
        label: 'Réussis un double salto arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back', turns: { min: 2 } }, eval: 'count', target: 1 },
    },
    // Back flip + grab on one landing: the flip and the grab tricks share one step's t.
    {
        id: 'C08',
        type: 'back',
        tier: 4,
        label: 'Salto arrière saisi',
        requires: ['reverse', 'grab'],
        goal: {
            eval: 'sequence',
            steps: [
                { type: 'trick', where: { kind: 'flip', direction: 'back' } },
                { type: 'trick', where: { kind: 'grab' } },
            ],
            within: 0.05,
            target: 1,
        },
    },
    {
        id: 'C09',
        type: 'tricks',
        tier: 1,
        label: 'Réussis 10 figures',
        goal: { on: 'trick', eval: 'count', target: 10 },
    },
    {
        id: 'C10',
        type: 'tricks',
        tier: 2,
        label: 'Réussis 30 figures',
        goal: { on: 'trick', eval: 'count', target: 30 },
    },
    {
        id: 'C11',
        type: 'tricks',
        tier: 3,
        label: 'Réussis 80 figures',
        goal: { on: 'trick', eval: 'count', target: 80 },
    },
    {
        id: 'C12',
        type: 'grab',
        tier: 1,
        label: 'Réussis 3 saisies',
        requires: ['grab'],
        goal: { on: 'trick', where: { kind: 'grab' }, eval: 'count', target: 3 },
    },
    {
        id: 'C13',
        type: 'grab',
        tier: 2,
        label: 'Réussis 2 saisies tendues',
        requires: ['grab'],
        goal: { on: 'trick', where: { kind: 'grab', variant: 'stretch' }, eval: 'count', target: 2 },
    },
    {
        id: 'C14',
        type: 'grind',
        tier: 1,
        label: 'Glisse sur 2 pierres',
        requires: ['grind'],
        goal: { on: 'trick', where: { kind: 'grind' }, eval: 'count', target: 2 },
    },
    {
        id: 'C15',
        type: 'grind',
        tier: 2,
        label: 'Réussis une cadence',
        requires: ['grind'],
        goal: { on: 'trick', where: { kind: 'cadence' }, eval: 'count', target: 1 },
    },
    // flow — Flow mode, speed, perfect launches, chains
    { id: 'C16', type: 'flow', tier: 1, label: 'Entre en Flow', goal: { on: 'flow:start', eval: 'count', target: 1 } },
    {
        id: 'C17',
        type: 'flow',
        tier: 2,
        label: 'Entre 2 fois en Flow',
        goal: { on: 'flow:start', eval: 'count', target: 2 },
    },
    {
        id: 'C18',
        type: 'flow',
        tier: 3,
        label: 'Entre 5 fois en Flow',
        goal: { on: 'flow:start', eval: 'count', target: 5 },
    },
    {
        id: 'C19',
        type: 'flow',
        tier: 4,
        label: 'Reste 60 s en Flow',
        goal: { on: 'flow:end', eval: 'count', sum: 'seconds', target: 60 },
    },
    { id: 'C20', type: 'speed', tier: 1, label: 'Atteins 30 m/s', goal: { tick: 'speed', target: 30 } },
    { id: 'C21', type: 'speed', tier: 2, label: 'Atteins 45 m/s', goal: { tick: 'speed', target: 45 } },
    { id: 'C22', type: 'speed', tier: 3, label: 'Atteins 50 m/s', goal: { tick: 'speed', target: 50 } },
    { id: 'C23', type: 'perfect', tier: 1, label: '3 envols parfaits', goal: { tick: 'perfects', target: 3 } },
    { id: 'C24', type: 'perfect', tier: 2, label: '20 envols parfaits', goal: { tick: 'perfects', target: 20 } },
    { id: 'C25', type: 'perfect', tier: 3, label: '60 envols parfaits', goal: { tick: 'perfects', target: 60 } },
    {
        id: 'C26',
        type: 'combo',
        tier: 1,
        label: 'Enchaîne ×3',
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C27',
        type: 'combo',
        tier: 2,
        label: 'Enchaîne ×4',
        goal: { on: 'combo:bank', where: { multiplier: { min: 4 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C28',
        type: 'combo',
        tier: 3,
        label: 'Enchaîne ×5',
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 1 },
    },
    {
        id: 'C29',
        type: 'combo',
        tier: 4,
        label: 'Encaisse ×5 trois fois',
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 3 },
    },
    // hazard — chasms, « au ras », obstacles
    {
        id: 'C30',
        type: 'chasm',
        tier: 1,
        label: 'Franchis 3 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 3 },
    },
    {
        id: 'C31',
        type: 'chasm',
        tier: 2,
        label: 'Franchis 8 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 8 },
    },
    {
        id: 'C32',
        type: 'chasm',
        tier: 3,
        label: 'Franchis 20 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 20 },
    },
    {
        id: 'C33',
        type: 'chasm',
        tier: 4,
        label: 'Franchis 40 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 40 },
    },
    {
        id: 'C34',
        type: 'close',
        tier: 2,
        label: 'Un passage AU RAS !',
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 1 },
    },
    {
        id: 'C35',
        type: 'close',
        tier: 3,
        label: '2 AU RAS ! en une course',
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 2 },
    },
    {
        id: 'C36',
        type: 'close',
        tier: 4,
        label: '3 AU RAS ! en une course',
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 3 },
    },
    {
        id: 'C37',
        type: 'hazard',
        tier: 1,
        label: 'Franchis 10 obstacles',
        requires: ['obstacles'],
        goal: { on: 'obstacle:clear', eval: 'count', target: 10 },
    },
    {
        id: 'C38',
        type: 'hazard',
        tier: 2,
        label: 'Franchis 30 obstacles',
        requires: ['obstacles'],
        goal: { on: 'obstacle:clear', eval: 'count', target: 30 },
    },
    {
        id: 'C39',
        type: 'hazard',
        tier: 3,
        label: 'Franchis 80 obstacles',
        requires: ['obstacles'],
        goal: { on: 'obstacle:clear', eval: 'count', target: 80 },
    },
    // endurance — the storm, clean riding, score
    { id: 'C40', type: 'survive', tier: 1, label: 'Survis 3 min', goal: { tick: 'time', target: 180 } },
    { id: 'C41', type: 'survive', tier: 2, label: 'Survis 5 min', goal: { tick: 'time', target: 300 } },
    { id: 'C42', type: 'survive', tier: 3, label: 'Survis 8 min', goal: { tick: 'time', target: 480 } },
    { id: 'C43', type: 'survive', tier: 4, label: 'Survis 12 min', goal: { tick: 'time', target: 720 } },
    { id: 'C44', type: 'clean', tier: 1, label: '1000 m sans chute', goal: { tick: 'clean', target: 1000 } },
    { id: 'C45', type: 'clean', tier: 2, label: '1500 m sans chute', goal: { tick: 'clean', target: 1500 } },
    { id: 'C46', type: 'clean', tier: 3, label: '6000 m sans chute', goal: { tick: 'clean', target: 6000 } },
    { id: 'C47', type: 'clean', tier: 4, label: '10 000 m sans chute', goal: { tick: 'clean', target: 10000 } },
    { id: 'C48', type: 'score', tier: 1, label: 'Score 5 000', goal: { tick: 'score', target: 5000 } },
    { id: 'C49', type: 'score', tier: 2, label: 'Score 20 000', goal: { tick: 'score', target: 20000 } },
    { id: 'C50', type: 'score', tier: 3, label: 'Score 60 000', goal: { tick: 'score', target: 60000 } },
    { id: 'C51', type: 'score', tier: 4, label: 'Score 200 000', goal: { tick: 'score', target: 200000 } },
]);

const BY_ID = new Map(CHALLENGES.map((def) => [def.id, def]));
export function challengeById(id: string): ChallengeDef | null {
    return BY_ID.get(id) ?? null;
}

// Challenge progress shown as a time (seconds) rather than a count.
function challengeUnit(def: ChallengeDef | null | undefined) {
    const tick = def?.goal?.tick;
    return tick === 'time' ? 's' : tick === 'speed' ? 'm/s' : tick === 'clean' ? 'm' : tick === 'score' ? 'pts' : '';
}

// ---------------------------------------------------------------- draw
function hash32(a: number, b: number) {
    let h = ((a >>> 0) ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return h >>> 0;
}

// Weight of a candidate for slots 1–2 (slot 0 is always the highest tier): one
// tier under the player's highest is the most likely, the highest and two under
// follow, the level's difficulty (1 easy … 5 hardest) leans toward the highest,
// and tier 1 stays possible (extra weight in the easiest biome).
function challengeWeight(tier: number, maxTier: number, difficulty = 1) {
    const gap = maxTier - tier;
    let weight = gap <= 0 ? 2 : gap === 1 ? 3 : gap === 2 ? 2 : 1;
    if (difficulty >= 3 && gap === 0) weight += 1;
    if (difficulty <= 1 && tier === 1) weight += 1;
    return weight;
}

// -> frozen list of CHALLENGE_COUNT definitions (distinct types, ≤ 2 per family).
// seed: the run seed; level: player level (1..20); difficulty: the level's (1..5).
export function drawChallenges(
    seed: number,
    {
        level = 1,
        difficulty = 1,
        features = null,
        count = CHALLENGE_COUNT,
    }: { level?: number; difficulty?: number; features?: Record<string, boolean> | null; count?: number } = {}
): readonly ChallengeDef[] {
    const maxTier = tierForLevel(Math.max(1, Math.floor(Number(level)) || 1));
    const pool = CHALLENGES.filter(
        (def) => def.tier <= maxTier && (!features || featuresAllow(def.requires, features))
    );
    const picked: ChallengeDef[] = [];
    const families: Record<string, number> = {};
    for (let slot = 0; slot < count; slot++) {
        let candidates = pool.filter(
            (def) =>
                !picked.some((p) => p.type === def.type) && (families[CHALLENGE_FAMILIES[def.type]] ?? 0) < FAMILY_LIMIT
        );
        // Slot 0: always a challenge of the player's highest tier.
        if (slot === 0) {
            const top = candidates.filter((def) => def.tier === maxTier);
            if (top.length) candidates = top;
        }
        if (!candidates.length) break;
        let total = 0;
        for (const def of candidates) total += challengeWeight(def.tier, maxTier, difficulty);
        let roll = hash32(hash32(seed >>> 0, 0x51ed27), slot * 7919 + 17) % total;
        let chosen = candidates[candidates.length - 1];
        for (const def of candidates) {
            roll -= challengeWeight(def.tier, maxTier, difficulty);
            if (roll < 0) {
                chosen = def;
                break;
            }
        }
        picked.push(chosen);
        const family = CHALLENGE_FAMILIES[chosen.type];
        families[family] = (families[family] ?? 0) + 1;
    }
    return Object.freeze(picked);
}

function challengeBonus(def: ChallengeDef | null | undefined) {
    return def ? (CHALLENGE_BONUS[def.tier] ?? 0) : 0;
}

// ---------------------------------------------------------------- evaluation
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

// Items are the HUD channel (`state.challenges`, UiAgent reads it):
// { id, label, type, tier, progress (integer shown), target, done, bonus, unit }.
export function createChallengeRun(
    defs: readonly ChallengeDef[] | null | undefined,
    { startX = 0 }: { startX?: number } = {}
): ChallengeRun {
    const items: ChallengeItem[] = [];
    const goals: ChallengeGoalState[] = [];
    for (const def of defs ?? []) {
        if (!def?.goal) continue;
        items.push({
            id: def.id,
            label: def.label,
            type: def.type,
            tier: def.tier,
            progress: 0,
            target: def.goal.target,
            done: false,
            bonus: challengeBonus(def),
            unit: challengeUnit(def),
        });
        goals.push({ def, value: 0, cursor: 0, t0: 0 });
    }
    return { items, goals, done: 0, allDone: false, setBonus: 0, faultX: startX, version: 0 };
}

function advance(run: ChallengeRun, index: number, value: number) {
    const goal = run.goals[index];
    const item = run.items[index];
    if (value <= goal.value) return 0;
    goal.value = value;
    const shown = Math.min(item.target, Math.floor(value));
    if (shown !== item.progress) {
        item.progress = shown;
        run.version++;
    }
    if (value < item.target) return 0;
    item.done = true;
    item.progress = item.target;
    run.done++;
    run.version++;
    if (run.done === run.items.length && run.items.length > 0) {
        run.allDone = true;
        let sum = 0;
        for (const entry of run.items) sum += entry.bonus;
        run.setBonus = Math.round((sum * CHALLENGE_SET_RATIO) / 50) * 50;
    }
    return 1 << index;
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
        const goal = run.goals[i],
            shape = goal.def.goal;
        if (shape.tick) continue;
        if (shape.eval === 'sequence') {
            const steps = shape.steps;
            const t = typeof payload?.t === 'number' ? payload.t : 0;
            if (goal.cursor > 0 && t - goal.t0 > shape.within) goal.cursor = 0;
            if (goal.cursor > 0 && type === steps[goal.cursor].type) {
                if (matches(payload, steps[goal.cursor].where)) {
                    goal.cursor++;
                    if (goal.cursor >= steps.length) {
                        goal.cursor = 0;
                        completed |= advance(run, i, goal.value + 1);
                    }
                    continue;
                }
                goal.cursor = 0;
            }
            if (type === steps[0].type && matches(payload, steps[0].where)) {
                goal.cursor = 1;
                goal.t0 = t;
            }
            continue;
        }
        if (!onType(shape.on, type) || !matches(payload, shape.where)) continue;
        const add = shape.sum ? Number(payload?.[shape.sum]) : 1;
        if (!(add > 0)) continue;
        completed |= advance(run, i, goal.value + add);
    }
    return completed;
}

// Continuous goals, once per simulation step. `sample` is duck-typed on the
// runtime state: runSeconds, x, speed, score, runStats.perfects. No allocation.
export function challengeTick(run: ChallengeRun | null | undefined, sample: ChallengeSample | null | undefined) {
    if (!run || run.allDone || !sample) return 0;
    let completed = 0;
    for (let i = 0; i < run.goals.length; i++) {
        if (run.items[i].done) continue;
        const tick = run.goals[i].def.goal.tick;
        if (!tick) continue;
        let value: number;
        switch (tick) {
            case 'time':
                value = Number(sample.runSeconds) || 0;
                break;
            case 'speed':
                value = Number(sample.speed) || 0;
                break;
            case 'clean':
                value = (Number(sample.x) || 0) - run.faultX;
                break;
            case 'score':
                value = Number(sample.score) || 0;
                break;
            case 'perfects':
                value = Number(sample.runStats?.perfects) || 0;
                break;
            default:
                value = 0;
        }
        completed |= advance(run, i, value);
    }
    return completed;
}

// HUD line (masteryText replacement): « Défis 1/3 · Enchaîne ×4 » or the progress
// of the next open challenge. Built only when `run.version` changes.
export function challengeText(run: ChallengeRun | null | undefined) {
    if (!run || !run.items.length) return '';
    if (run.allDone) return `Défis ${run.done}/${run.items.length} · tous réussis`;
    const next = run.items.find((item) => !item.done);
    if (!next) return '';
    const progress = next.target > 1 ? ` · ${formatProgress(next)}` : '';
    return `Défis ${run.done}/${run.items.length} · ${next.label}${progress}`;
}

export function formatProgress(item: ChallengeItem) {
    if (item.unit === 's') {
        const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
        return `${clock(item.progress)}/${clock(item.target)}`;
    }
    if (item.unit === 'm/s') return `${item.progress}/${item.target} m/s`;
    return `${item.progress}/${item.target}`;
}
