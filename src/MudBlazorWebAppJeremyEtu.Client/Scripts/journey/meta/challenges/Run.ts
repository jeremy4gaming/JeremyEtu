// État d'une course : création, progression des défis et prime d'ensemble.
import { deepFreeze } from '../catalog/Freeze.ts';
import type { ChallengeDef, ChallengeGoalState, ChallengeItem, ChallengeRun } from './Types.ts';
import { required } from '../../../shared/required.ts';
// In-run score bonus per challenge tier (never scaled by Flow) and the set bonus ratio.
const CHALLENGE_BONUS: Readonly<Record<number, number>> = deepFreeze<Record<number, number>>({
    1: 400,
    2: 1000,
    3: 3000,
    4: 8000,
});
const CHALLENGE_SET_RATIO = 0.5;

// Challenge progress shown as a time (seconds) rather than a count.
function challengeUnit(def: ChallengeDef | null | undefined) {
    const tick = def?.goal?.tick;
    return tick === 'time' ? 's' : tick === 'speed' ? 'm/s' : tick === 'clean' ? 'm' : tick === 'score' ? 'pts' : '';
}

function challengeBonus(def: ChallengeDef | null | undefined) {
    return def ? (CHALLENGE_BONUS[def.tier] ?? 0) : 0;
}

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

export function advance(run: ChallengeRun, index: number, value: number) {
    const goal = required(run.goals[index], 'run.goals[index]');
    const item = required(run.items[index], 'run.items[index]');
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
