// Types des défis de course : définitions, objectifs, état d'une course et charges utiles.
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
