// Draws the challenges of a run: the same seed, level and difficulty give the same ones.
import { tierForLevel, type Tier } from '../catalog.ts';
import { hash32 } from '../../../shared/random.ts';
import { CHALLENGE_COUNT, CHALLENGE_FAMILIES, CHALLENGES, FAMILY_LIMIT } from './pool.ts';
import type { ChallengeDef } from './types.ts';

// One tier under the highest one is the most likely; the highest and two under follow. A hard landscape leans towards
// the highest, and the easiest keeps room for the first.
function weightOf({ tier }: ChallengeDef, highest: Tier, difficulty: number) {
    const gap = highest - tier;
    const weight = gap === 1 ? 3 : gap === 3 ? 1 : 2;
    return weight + (difficulty >= 3 && gap === 0 ? 1 : 0) + (difficulty <= 1 && tier === 1 ? 1 : 0);
}

/** Never twice the same type, nor a whole draw from one family. The first is always of the highest tier. */
export function drawChallenges(seed: number, { level, difficulty }: { level: number; difficulty: number }) {
    const highest = tierForLevel(level);
    const picked: ChallengeDef[] = [];
    const familyOf = ({ type }: ChallengeDef) => CHALLENGE_FAMILIES[type];
    const fits = (def: ChallengeDef) =>
        def.tier <= highest &&
        (picked.length > 0 || def.tier === highest) &&
        picked.every((other) => other.type !== def.type) &&
        picked.filter((other) => familyOf(other) === familyOf(def)).length < FAMILY_LIMIT;
    while (picked.length < CHALLENGE_COUNT) {
        const candidates = CHALLENGES.filter(fits);
        const total = candidates.reduce((sum, def) => sum + weightOf(def, highest, difficulty), 0);
        let roll = hash32(hash32(seed, 0x51ed27), picked.length * 7919 + 17) % total;
        const chosen = candidates.find((def) => (roll -= weightOf(def, highest, difficulty)) < 0);
        if (!chosen) break;
        picked.push(chosen);
    }
    return picked;
}
