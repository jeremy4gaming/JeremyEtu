import type { Medals } from './Types.ts';

// Épreuve chronométrée de chaque long niveau : durée totale de la course, en secondes.
// Le robot de référence finit les Jardins en 99 s, Marées en 92 s et l'Orage en 105 s : l'or demande un parcours net
// et rapide, l'argent un parcours propre, le bronze d'aller au bout sans se perdre. Seuils à recaler après de vrais essais.
export const LEVEL_MEDALS: Readonly<Record<string, Readonly<Medals>>> = Object.freeze({
    jardins: Object.freeze({ gold: 150, silver: 200, bronze: 270 }),
    marees: Object.freeze({ gold: 140, silver: 190, bronze: 260 }),
    orage: Object.freeze({ gold: 155, silver: 210, bronze: 285 }),
});
