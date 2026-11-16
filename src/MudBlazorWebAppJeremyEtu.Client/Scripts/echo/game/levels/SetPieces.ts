import type { Draft } from './Draft.ts';

// Séquences réutilisables, posées par-dessus le chemin principal d'un niveau. Elles donnent à chaque passage un
// geste à apprendre et une récompense à aller chercher, sans jamais fermer la route du bas : qui les rate continue.
//
//   skyHop     une file de fleurs-tremplins flottantes au-dessus du chemin : chacune lance vers la suivante, jusqu'à
//              un rebord qui porte une récompense. Des arcs d'éclats dessinent les rebonds.
//   leafLifts  des feuilles-ascenseurs qui montent et descendent en décalé, vers un rebord haut et sa récompense.
//   hills      un sol qui ondule au lieu d'un plat : montée, creux, bosse, avec une traînée d'éclats.
//   arenaSteps deux gradins dans une arène de boss : un refuge au-dessus des ondes, et un cœur à aller chercher.
export type Reward = 'memory' | 'heart' | 'cage' | 'shards';

function reward(d: Draft, kind: Reward, x: number, top: number) {
    if (kind === 'cage') d.foe('cage', x, top, { patrol: 0 });
    else if (kind === 'shards') d.arc(x - 1.2, top + 1.2, 5, 0.6, 0.8);
    else d.pickup(kind, x, top + 1.5);
}

// `from` : abscisse de la première fleur ; `floor` : hauteur du sol dessous. Un perchoir permet de s'élancer ; les
// fleurs sont plus hautes que la tête de qui saute au sol, pour ne jamais happer un passant.
export function skyHop(d: Draft, from: number, floor: number, count: number, prize: Reward, gap = 5) {
    const rise = 0.9;
    d.ledge(from - 3.4, floor + 2.3, 2.4);
    const base = floor + 4.7;
    for (let index = 0; index < count; index++) {
        const x = from + index * gap;
        const y = base + index * rise;
        // Inclinée vers l'avant : chaque fleur lance vers la suivante.
        d.bloom(x, y, 15, 24);
        d.arc(x + 0.8, y + 2.2, 4, (gap - 1.6) / 3, 1.3);
    }
    const end = from + count * gap;
    const top = base + count * rise;
    d.ledge(end - 0.6, top, 4.6);
    reward(d, prize, end + 2, top);
    return { end: end + 4, top };
}

// Des feuilles-ascenseurs de 2,6 m, en décalé d'un quart de période : on monte de l'une à l'autre.
export function leafLifts(d: Draft, from: number, floor: number, count: number, prize: Reward, period = 2.6) {
    for (let index = 0; index < count; index++) {
        const x = from + index * 4.6;
        const mid = floor + 2.4 + index * 1.7;
        d.ledge(x, mid, 2.6, { motion: { amplitude: 1.1, period, phase: (index * Math.PI) / 2 } });
        d.arc(x + 0.2, mid + 2, 4, 0.7, 0.5);
    }
    const end = from + count * 4.6;
    const top = floor + 2.4 + count * 1.7;
    d.ledge(end, top, 4.6);
    reward(d, prize, end + 2.3, top);
    return { end: end + 4.6, top };
}

// Remplace `width` mètres de plat par une ondulation qui revient à la hauteur de départ.
export function hills(d: Draft, width: number, swell = 1.4) {
    const start = d.x;
    const base = d.y;
    const quarter = width / 4;
    d.slopeTo(quarter, base + swell)
        .slopeTo(quarter, base - swell * 0.5)
        .slopeTo(quarter, base + swell * 0.7)
        .slopeTo(quarter, base);
    d.trail(start, start + width);
    return d;
}

// Deux gradins au-dessus du sol d'une arène (les ondes du boss passent dessous), avec un cœur sur le plus haut.
export function arenaSteps(d: Draft, arena: number, floor: number) {
    d.ledge(arena + 9, floor + 3, 4.5).ledge(arena + 15.5, floor + 5.6, 4);
    d.arc(arena + 9.4, floor + 4.2, 5, 0.9, 0.5);
    d.pickup('heart', arena + 17.5, floor + 7.1);
    d.ledge(arena + 49, floor + 3, 4.5);
    d.arc(arena + 49.4, floor + 4.2, 5, 0.9, 0.5);
}
