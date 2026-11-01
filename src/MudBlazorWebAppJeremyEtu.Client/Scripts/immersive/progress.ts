// Progression d'un niveau : longueur de parcours, pourcentage, limites de sortie.
// Fonctions pures : les valeurs lues dans l'état sont passées en paramètres.

import { LEVEL_DURATION, WORLD } from './config.ts';

export function targetDurationSeconds(difficulty: number | string | null | undefined) {
    const clamped = Math.max(1, Math.min(10, Number(difficulty) || 1));
    return Math.max(LEVEL_DURATION.minSeconds, Math.min(60, 27 + clamped * 3.3));
}

export function playLength(
    authoredLength: number | string | null | undefined,
    computedLength: number,
    difficulty: number | string | null | undefined
) {
    const authored = Math.max(Number(authoredLength) || 0, computedLength);
    const minLength = WORLD.runSpeed * targetDurationSeconds(difficulty);
    const maxLength = WORLD.runSpeed * LEVEL_DURATION.maxSeconds;
    return Math.min(Math.max(authored, minLength), maxLength);
}

export function progressPercent(x: number, levelLength: number) {
    return Math.min(100, Math.round((x / Math.max(levelLength, 1)) * 100));
}

export function isOutOfBounds(y: number) {
    return y < -15 || y > 20;
}
