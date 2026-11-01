// Titres du carnet (par niveau puis par étoiles) et récompenses d'étoiles.
import { deepFreeze } from './Freeze.ts';
import { COSMETICS } from './Cosmetics.ts';
import { required } from '../../../shared/required.ts';

// Carnet titles (text under the name), by level; no gameplay effect.
const TITLES = deepFreeze([
    { level: 1, name: 'Voyageur' },
    { level: 8, name: 'Guetteur' },
    { level: 12, name: 'Passeur' },
    { level: 14, name: 'Pisteur' },
    { level: 16, name: 'Veilleur' },
    { level: 18, name: 'Horizon' },
]);

function titleForLevel(level: number) {
    let title = required(TITLES[0], 'TITLES[0]').name;
    for (const entry of TITLES) if (level >= entry.level) title = entry.name;
    return title;
}

// Flow V4: past level 20 every 5 stars grants something — a cosmetic
// (Catalog COSMETICS source {type: 'stars'}) or a title, alternating.
const STAR_TITLES = deepFreeze([
    { stars: 10, name: 'Astre errant' },
    { stars: 20, name: 'Gardien des étoiles' },
    { stars: 30, name: 'Horizon sans fin' },
    { stars: 40, name: "Porteur d'aube" },
    { stars: 50, name: 'Légende des sables' },
]);

export function titleFor(level: number, stars = 0) {
    let title = titleForLevel(level);
    for (const entry of STAR_TITLES) if (stars >= entry.stars) title = entry.name;
    return title;
}

// Every star milestone (5, 10, … 50) with what it grants, for the Carnet.
export function starRewards() {
    const out: { stars: number; kind: 'title' | 'cosmetic' | 'none'; name: string | null; id: string | null }[] = [];
    for (let stars = 5; stars <= 50; stars += 5) {
        const title = STAR_TITLES.find((entry) => entry.stars === stars);
        const item = COSMETICS.find((entry) => entry.source.type === 'stars' && entry.source.stars === stars);
        out.push({
            stars,
            kind: title ? 'title' : item ? 'cosmetic' : 'none',
            name: title?.name ?? item?.name ?? null,
            id: item?.id ?? null,
        });
    }
    return out;
}
