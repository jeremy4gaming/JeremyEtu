import { CHALLENGE_COUNT } from '../Challenges.ts';
import type { Save } from '../Save.ts';
import type { Payload, RunReport, RunSummary, Run } from './Types.ts';

type LifetimeCounter = (lifetime: Record<string, number>, payload: Payload | null | undefined) => void;

const LIFETIME_COUNTERS = new Map<string, LifetimeCounter>([
    [
        'trick',
        (lifetime, payload) => {
            lifetime.tricks++;
            if (payload?.kind === 'flip' && payload.direction === 'back') lifetime.backFlips++;
            if (payload?.kind === 'flip' && payload.turns !== undefined && payload.turns > lifetime.maxTurns)
                lifetime.maxTurns = Math.floor(payload.turns);
        },
    ],
    [
        'flow:start',
        (lifetime) => {
            lifetime.flows++;
        },
    ],
    [
        'flow:end',
        (lifetime, payload) => {
            if (payload?.seconds !== undefined && payload.seconds > 0)
                lifetime.flowSeconds = Math.round((lifetime.flowSeconds + payload.seconds) * 10) / 10;
        },
    ],
    [
        'gap:clear',
        (lifetime, payload) => {
            lifetime.chasms++;
            if (payload?.close === true) lifetime.closeCalls++;
        },
    ],
    [
        'obstacle:clear',
        (lifetime, payload) => {
            lifetime.hazards++;
            if (payload?.close === true) lifetime.closeCalls++;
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

export function commitLifetime(save: Save, run: Run, info: RunSummary, report: RunReport, seconds: number) {
    const lifetime = save.lifetime;
    lifetime.libreRuns++;
    lifetime.stormRuns++;
    lifetime.stormSeconds = Math.round((lifetime.stormSeconds + seconds) * 10) / 10;
    if (seconds > lifetime.longestStorm) lifetime.longestStorm = Math.round(seconds * 10) / 10;
    if (report.reason === 'storm') lifetime.stormCatches++;
    lifetime.perfects += Math.max(0, Math.floor(Number(info.perfects) || 0));
    const done = report.challenges.filter((entry) => entry.done).length;
    lifetime.challenges += done;
    if (done >= CHALLENGE_COUNT) lifetime.challengeSets++;
    const score = Math.max(0, Math.floor(Number(info.score) || 0));
    if (score > lifetime.bestScore) lifetime.bestScore = score;
}
