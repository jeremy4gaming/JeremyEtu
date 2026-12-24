import { CHALLENGES, openChallenges } from '../../../Scripts/journey/meta/challenges.ts';
import { required } from '../../../Scripts/shared/required.ts';

/** The challenges of a run, chosen instead of drawn. */
export const challengesOf = (...ids: string[]) =>
    openChallenges(
        ids.map((id) =>
            required(
                CHALLENGES.find((challenge) => challenge.id === id),
                id
            )
        )
    );

export const allDone = (...ids: string[]) =>
    challengesOf(...ids).map((challenge) => ({ ...challenge, progress: challenge.def.goal.target, done: true }));
