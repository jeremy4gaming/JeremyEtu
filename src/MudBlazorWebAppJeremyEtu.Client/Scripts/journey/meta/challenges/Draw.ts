// Tirage déterministe des défis d'une course, selon la graine, le niveau et la difficulté.
import { featuresAllow, tierForLevel } from '../Catalog.ts';
import { CHALLENGE_COUNT, CHALLENGE_FAMILIES, CHALLENGES, FAMILY_LIMIT } from './Pool.ts';
import type { ChallengeDef } from './Types.ts';
import { required } from '../../../shared/required.ts';

// ---------------------------------------------------------------- draw
function hash32(a: number, b: number) {
    let h = ((a >>> 0) ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return h >>> 0;
}

// Weight of a candidate for slots 1–2 (slot 0 is always the highest tier): one
// tier under the player's highest is the most likely, the highest and two under
// follow, the level's difficulty (1 easy … 5 hardest) leans toward the highest,
// and tier 1 stays possible (extra weight in the easiest biome).
function challengeWeight(tier: number, maxTier: number, difficulty = 1) {
    const gap = maxTier - tier;
    let weight = gap <= 0 ? 2 : gap === 1 ? 3 : gap === 2 ? 2 : 1;
    if (difficulty >= 3 && gap === 0) weight += 1;
    if (difficulty <= 1 && tier === 1) weight += 1;
    return weight;
}

// -> frozen list of CHALLENGE_COUNT definitions (distinct types, ≤ 2 per family).
// seed: the run seed; level: player level (1..20); difficulty: the level's (1..5).
export function drawChallenges(
    seed: number,
    {
        level = 1,
        difficulty = 1,
        features = null,
        count = CHALLENGE_COUNT,
    }: { level?: number; difficulty?: number; features?: Record<string, boolean> | null; count?: number } = {}
): readonly ChallengeDef[] {
    const maxTier = tierForLevel(Math.max(1, Math.floor(Number(level)) || 1));
    const pool = CHALLENGES.filter(
        (def) => def.tier <= maxTier && (!features || featuresAllow(def.requires, features))
    );
    const picked: ChallengeDef[] = [];
    const families: Record<string, number> = {};
    for (let slot = 0; slot < count; slot++) {
        let candidates = pool.filter(
            (def) =>
                !picked.some((p) => p.type === def.type) &&
                (families[required(CHALLENGE_FAMILIES[def.type], 'CHALLENGE_FAMILIES[type]')] ?? 0) < FAMILY_LIMIT
        );
        // Slot 0: always a challenge of the player's highest tier.
        if (slot === 0) {
            const top = candidates.filter((def) => def.tier === maxTier);
            if (top.length) candidates = top;
        }
        if (!candidates.length) break;
        let total = 0;
        for (const def of candidates) total += challengeWeight(def.tier, maxTier, difficulty);
        let roll = hash32(hash32(seed >>> 0, 0x51ed27), slot * 7919 + 17) % total;
        let chosen = required(candidates[candidates.length - 1], 'candidates');
        for (const def of candidates) {
            roll -= challengeWeight(def.tier, maxTier, difficulty);
            if (roll < 0) {
                chosen = def;
                break;
            }
        }
        picked.push(chosen);
        const family = required(CHALLENGE_FAMILIES[chosen.type], 'CHALLENGE_FAMILIES[type]');
        families[family] = (families[family] ?? 0) + 1;
    }
    return Object.freeze(picked);
}
