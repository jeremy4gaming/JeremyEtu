// Texte du HUD et mise en forme de la progression des défis.
import type { ChallengeItem, ChallengeRun } from './Types.ts';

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
