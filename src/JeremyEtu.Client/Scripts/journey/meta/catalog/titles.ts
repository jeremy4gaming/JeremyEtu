// Titles of the logbook (by level, then by stars), and the rewards of the stars.
import { deepFreeze } from '../../../shared/freeze.ts';
import { COSMETICS } from './cosmetics.ts';
import { required } from '../../../shared/required.ts';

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

const STAR_TITLES = deepFreeze([
    { stars: 10, name: 'Astre errant' },
    { stars: 20, name: 'Gardien des étoiles' },
    { stars: 30, name: 'Horizon sans fin' },
    { stars: 40, name: 'Porteur d’aube' },
    { stars: 50, name: 'Légende des sables' },
]);

export function titleFor(level: number, stars = 0) {
    let title = titleForLevel(level);
    for (const entry of STAR_TITLES) if (stars >= entry.stars) title = entry.name;
    return title;
}

/** What the stars give, every five of them: a title or a cosmetic. */
export const STAR_REWARDS = deepFreeze(
    [
        ...STAR_TITLES.map(({ stars, name }) => ({ stars, isTitle: true, name })),
        ...COSMETICS.flatMap(({ feat, name }) =>
            feat?.kind === 'stars' ? [{ stars: feat.stars, isTitle: false, name }] : []
        ),
    ].sort((a, b) => a.stars - b.stars)
);
