import { CHALLENGE_SET_XP, CHALLENGE_XP, MASTERY_XP } from '../Catalog.ts';
import { CHALLENGE_COUNT, challengeById } from '../Challenges.ts';
import type { ChallengeDef } from '../Challenges.ts';
import type { ChallengeInfo, ChallengeReport, Run, RunSummary } from './Types.ts';

const popcount3 = (bits: number) => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1);

// Challenge ids completed this run: the `mastery:complete {challengeId}` events,
// plus the summary's list (both come from the same runtime). At most 3, known ids.
function doneChallenges(run: Run, info: RunSummary) {
    const ids = [...run.challengeIds];
    if (Array.isArray(info.challenges)) {
        for (const entry of info.challenges) {
            if (ids.length >= CHALLENGE_COUNT) break;
            if (entry?.done === true && entry.id !== undefined && challengeById(entry.id) && !ids.includes(entry.id))
                ids.push(entry.id);
        }
    }
    return ids;
}

export function challengeXp(run: Run, info: RunSummary, mastery: number) {
    const ids = doneChallenges(run, info);
    if (!ids.length) return popcount3(mastery) * MASTERY_XP; // legacy mastery (no challenge ids)
    let xp = 0;
    for (const id of ids) xp += CHALLENGE_XP[(challengeById(id) as ChallengeDef).tier] ?? 0; // ids come from doneChallenges (known ids)
    return xp + (ids.length >= CHALLENGE_COUNT ? CHALLENGE_SET_XP : 0);
}

function summaryChallenges(info: RunSummary, done: string[]): Array<ChallengeInfo & { id: string }> {
    if (!Array.isArray(info.challenges)) return done.map((id) => ({ id, done: true }));
    return info.challenges
        .filter(
            (entry): entry is ChallengeInfo & { id: string } => entry?.id !== undefined && !!challengeById(entry.id)
        )
        .slice(0, CHALLENGE_COUNT);
}

export function runChallenges(run: Run, info: RunSummary): ChallengeReport[] {
    if (run.mode !== 'libre') return [];
    const done = doneChallenges(run, info);
    return summaryChallenges(info, done).map((entry) => {
        const def = challengeById(entry.id) as ChallengeDef; // filtered above / from doneChallenges
        const isDone = done.includes(def.id);
        const target = def.goal.target;
        return {
            id: def.id,
            label: def.label,
            type: def.type,
            tier: def.tier,
            done: isDone,
            progress: isDone ? target : Math.max(0, Math.min(target, Math.floor(Number(entry.progress) || 0))),
            target,
            xp: CHALLENGE_XP[def.tier] ?? 0,
        };
    });
}
