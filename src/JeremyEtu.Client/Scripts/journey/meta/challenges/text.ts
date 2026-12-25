import type { Challenge } from './types.ts';

const whole = new Intl.NumberFormat('fr-FR');
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** « 1/3 », « 12/30 m/s » or « 2:05/5:00 ». */
export function formatProgress({ def: { goal }, progress }: Challenge) {
    const gauge = goal.eval === 'gauge' ? goal.gauge : null;
    if (gauge === 'time') return `${clock(progress)}/${clock(goal.target)}`;
    return `${whole.format(progress)}/${whole.format(goal.target)}${gauge === 'speed' ? ' m/s' : ''}`;
}
