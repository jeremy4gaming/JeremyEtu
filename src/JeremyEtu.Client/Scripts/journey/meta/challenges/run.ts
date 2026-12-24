// The challenges of a run, from its start to its end.
import type { Tier } from '../catalog.ts';
import type { RunEvent } from '../events.ts';
import { createGoalState, stepGoal } from '../goals.ts';
import type { Challenge, ChallengeDef, Gauges } from './types.ts';

/** Points given at once, which Flow does not multiply. */
const BONUS: Readonly<Record<Tier, number>> = Object.freeze({ 1: 400, 2: 1000, 3: 3000, 4: 8000 });

export const challengeBonus = ({ def }: Challenge) => BONUS[def.tier];

/** For all of them in one run: half as much again. */
export const setBonus = (challenges: readonly Challenge[]) =>
    Math.round(challenges.reduce((sum, challenge) => sum + challengeBonus(challenge), 0) / 100) * 50;

export const openChallenges = (defs: readonly ChallengeDef[]): Challenge[] =>
    defs.map((def) => ({ def, state: createGoalState(), progress: 0, done: false }));

/** They count from the start of the run, and in the only landscape that it crosses. */
const WHOLE_RUN = { levelId: '', startT: 0, startX: 0 };

/** Returns the challenges that this event completes. */
export const challengeEvent = (challenges: readonly Challenge[], event: RunEvent) =>
    challenges.filter((challenge) => {
        const { goal } = challenge.def;
        if (challenge.done || goal.eval === 'gauge') return false;
        return stepGoal(goal, challenge.state, event, WHOLE_RUN) && reaches(challenge, challenge.state.progress);
    });

/** Returns the challenges that the gauges complete. */
export const challengeTick = (challenges: readonly Challenge[], gauges: Gauges) =>
    challenges.filter((challenge) => {
        const { goal } = challenge.def;
        return !challenge.done && goal.eval === 'gauge' && reaches(challenge, gauges[goal.gauge]);
    });

function reaches(challenge: Challenge, value: number) {
    const { target } = challenge.def.goal;
    challenge.progress = Math.max(challenge.progress, Math.min(target, Math.floor(value)));
    challenge.done = challenge.progress === target;
    return challenge.done;
}
