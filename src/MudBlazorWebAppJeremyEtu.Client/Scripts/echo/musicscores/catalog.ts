import type { ScoreData } from './types.ts';
import { JARDINS } from './data-jardins.ts';
import { MAREES } from './data-marees.ts';
import { ORAGE } from './data-orage.ts';
import { GALERIE } from './data-galerie.ts';
import { CADENCE_AUBE } from './data-cadence-aube.ts';
import { CADENCE_CUIVRE } from './data-cadence-cuivre.ts';
import { CADENCE_VERRE } from './data-cadence-verre.ts';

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
