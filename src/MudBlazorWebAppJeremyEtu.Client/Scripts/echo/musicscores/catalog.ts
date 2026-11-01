import type { ScoreData } from './types.ts';
import { JARDINS, MAREES, ORAGE, GALERIE } from './data-compositions.ts';
import { CADENCE_AUBE, CADENCE_CUIVRE, CADENCE_VERRE } from './data-cadences.ts';

export const SCORE_DATA: readonly ScoreData[] = Object.freeze([
    JARDINS,
    MAREES,
    ORAGE,
    GALERIE,
    CADENCE_AUBE,
    CADENCE_CUIVRE,
    CADENCE_VERRE,
]);
export const SCORE_IDS = Object.freeze(SCORE_DATA.map((score) => score.id));
