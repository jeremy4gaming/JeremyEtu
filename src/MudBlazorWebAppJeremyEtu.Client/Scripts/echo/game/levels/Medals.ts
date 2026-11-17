import type { Medals } from './Types.ts';

// Épreuve chronométrée de chaque long niveau : durée totale de la course, en secondes.
// Versions 6 (la galerie) : le robot de référence finit les Jardins en 89 s, Marées en 111 s et l'Orage en 102 s.
// L'or demande un parcours net et rapide, l'argent un parcours propre, le bronze d'aller au bout sans se perdre.
// Versions 5 (adresse directe) : seuils d'origine. Tous les seuils sont à recaler après de vrais essais.
export const LEVEL_MEDALS: Readonly<Record<string, Readonly<Medals>>> = Object.freeze({
    jardins: Object.freeze({ gold: 125, silver: 170, bronze: 240 }),
    // La Vanne-mère se combat aussi à la nage (arène inondée) : le combat est plus long.
    marees: Object.freeze({ gold: 170, silver: 225, bronze: 300 }),
    // Le Cœur de l'orage s'élève à sa dernière phase : on l'abat en renvoyant ses tirs, le combat est plus long.
    orage: Object.freeze({ gold: 150, silver: 200, bronze: 270 }),
    jardins5: Object.freeze({ gold: 150, silver: 200, bronze: 270 }),
    marees5: Object.freeze({ gold: 140, silver: 190, bronze: 260 }),
    orage5: Object.freeze({ gold: 160, silver: 215, bronze: 285 }),
});
