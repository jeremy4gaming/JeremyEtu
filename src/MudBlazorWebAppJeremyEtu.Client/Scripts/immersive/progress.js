// @ts-check
// Progression d'un niveau : longueur de parcours, pourcentage, limites de sortie.
// Fonctions pures : les valeurs lues dans l'état sont passées en paramètres.

import { LEVEL_DURATION, WORLD } from './config.js';

/** @param {number | string | null | undefined} difficulty */
export function targetDurationSeconds(difficulty) {
    const clamped = Math.max(1, Math.min(10, Number(difficulty) || 1));
    return Math.max(LEVEL_DURATION.minSeconds, Math.min(60, 27 + clamped * 3.3));
}

/**
 * @param {number | string | null | undefined} authoredLength
 * @param {number} computedLength
 * @param {number | string | null | undefined} difficulty
 */
export function playLength(authoredLength, computedLength, difficulty) {
    const authored = Math.max(Number(authoredLength) || 0, computedLength);
    const minLength = WORLD.runSpeed * targetDurationSeconds(difficulty);
    const maxLength = WORLD.runSpeed * LEVEL_DURATION.maxSeconds;
    return Math.min(Math.max(authored, minLength), maxLength);
}

/**
 * @param {number} x
 * @param {number} levelLength
 */
export function progressPercent(x, levelLength) {
    return Math.min(100, Math.round((x / Math.max(levelLength, 1)) * 100));
}

/** @param {number} y */
export function isOutOfBounds(y) {
    return y < -15 || y > 20;
}
