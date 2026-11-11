import { CHALLENGE_COUNT } from '../Challenges.ts';
import type { Save } from '../Save.ts';
import type { Payload, RunReport, RunSummary, Run } from './Types.ts';
import { required } from '../../../shared/required.ts';

type LifetimeCounter = (lifetime: Record<string, number>, payload: Payload | null | undefined) => void;

// Every save holds all lifetime keys (see emptyLifetime).
function counter(lifetime: Record<string, number>, key: string) {
    return required(lifetime[key], 'lifetime counter');
}

function bump(lifetime: Record<string, number>, key: string, amount = 1) {
    lifetime[key] = counter(lifetime, key) + amount;
}

const LIFETIME_COUNTERS = new Map<string, LifetimeCounter>([
    [
        'trick',
        (lifetime, payload) => {
            bump(lifetime, 'tricks');
            if (payload?.kind === 'flip' && payload.direction === 'back') bump(lifetime, 'backFlips');
            if (
                payload?.kind === 'flip' &&
                payload.turns !== undefined &&
                payload.turns > counter(lifetime, 'maxTurns')
            )
                lifetime['maxTurns'] = Math.floor(payload.turns);
        },
    ],
    [
        'flow:start',
        (lifetime) => {
            bump(lifetime, 'flows');
        },
    ],
    [
        'flow:end',
        (lifetime, payload) => {
            if (payload?.seconds !== undefined && payload.seconds > 0)
                lifetime['flowSeconds'] = Math.round((counter(lifetime, 'flowSeconds') + payload.seconds) * 10) / 10;
        },
    ],
    [
        'gap:clear',
        (lifetime, payload) => {
            bump(lifetime, 'chasms');
            if (payload?.close === true) bump(lifetime, 'closeCalls');
        },
    ],
    [
        'obstacle:clear',
        (lifetime, payload) => {
            bump(lifetime, 'hazards');
            if (payload?.close === true) bump(lifetime, 'closeCalls');
        },
    ],
]);

// In-run lifetime counters (Libre and Voyage; Zen is inert). Discrete events only.
export function countLifetime(
    lifetime: Record<string, number> | null | undefined,
    type: string,
    payload: Payload | null | undefined
) {
    if (!lifetime) return;
    LIFETIME_COUNTERS.get(type)?.(lifetime, payload);
}

export function commitLifetime(save: Save, _run: Run, info: RunSummary, report: RunReport, seconds: number) {
    const lifetime = save.lifetime;
    bump(lifetime, 'libreRuns');
    bump(lifetime, 'stormRuns');
    lifetime['stormSeconds'] = Math.round((counter(lifetime, 'stormSeconds') + seconds) * 10) / 10;
    if (seconds > counter(lifetime, 'longestStorm')) lifetime['longestStorm'] = Math.round(seconds * 10) / 10;
    if (report.reason === 'storm') bump(lifetime, 'stormCatches');
    bump(lifetime, 'perfects', Math.max(0, Math.floor(Number(info.perfects) || 0)));
    const done = report.challenges.filter((entry) => entry.done).length;
    bump(lifetime, 'challenges', done);
    if (done >= CHALLENGE_COUNT) bump(lifetime, 'challengeSets');
    const score = Math.max(0, Math.floor(Number(info.score) || 0));
    if (score > counter(lifetime, 'bestScore')) lifetime['bestScore'] = score;
}
