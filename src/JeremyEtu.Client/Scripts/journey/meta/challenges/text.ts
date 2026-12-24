// The challenges in words, for the HUD.
import { required } from '../../../shared/required.ts';
import type { Challenge } from './types.ts';

/** « Défis 1/3 · Enchaîne ×4 »: how many are done, and the next one. */
export function challengeText(challenges: readonly Challenge[]) {
    const left = challenges.filter((challenge) => !challenge.done);
    const count = `Défis ${challenges.length - left.length}/${challenges.length}`;
    if (left.length === 0) return `${count} · tous réussis`;
    const next = required(left[0], 'next challenge');
    return `${count} · ${next.def.label}${next.def.goal.target > 1 ? ` · ${formatProgress(next)}` : ''}`;
}

const whole = new Intl.NumberFormat('fr-FR');
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function formatProgress({ def: { goal }, progress }: Challenge) {
    const gauge = goal.eval === 'gauge' ? goal.gauge : null;
    if (gauge === 'time') return `${clock(progress)}/${clock(goal.target)}`;
    return `${whole.format(progress)}/${whole.format(goal.target)}${gauge === 'speed' ? ' m/s' : ''}`;
}
