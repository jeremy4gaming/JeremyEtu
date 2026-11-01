// Courbe d'XP, médailles, records et XP des défis de course.
import { deepFreeze } from './Freeze.ts';
import { required } from '../../../shared/required.ts';

// ---------------------------------------------------------------- XP curve
export const LEVEL_CAP = 20;
const XP_BASE = 200; // level 1 -> 2
const XP_STEP = 50; // + per level
export const STAR_XP = 1000; // beyond the cap: one « étoile » per 1000 XP
export const XP_MAX = 1e9;
export const DISTANCE_XP_METERS = 25;
export const DISTANCE_XP_CAP = 80; // per run (= 2000 m), anti-AFK
export const MASTERY_XP = 20; // each per-run mastery goal, Libre only
const COMBO_XP: Readonly<Record<number, number>> = deepFreeze({ 2: 10, 3: 20, 4: 35, 5: 50 }); // best bank only
export const MISSION_XP: Readonly<Record<number, number>> = deepFreeze({ 1: 60, 2: 100, 3: 160, 4: 250 });
export const ECHO_XP_RATIO = 0.5;
export const MEMORY_XP = 30;
const TIER_LEVELS: Readonly<Record<number, number>> = deepFreeze({ 1: 1, 2: 3, 3: 7, 4: 12 });
export const MISSION_SLOTS = 3;
export const HINT_IDLE_RUNS = 3;

// XP needed to go from `level` to `level + 1` (0 at or beyond the cap).
export function xpForLevel(level: number) {
    const l = Math.floor(level);
    if (!(l >= 1) || l >= LEVEL_CAP) return 0;
    return XP_BASE + XP_STEP * (l - 1);
}

// Cumulative XP to reach `level`: 200(n−1) + 25(n−1)(n−2).
export function xpToReachLevel(level: number) {
    const n = Math.max(1, Math.min(LEVEL_CAP, Math.floor(level) || 1));
    return XP_BASE * (n - 1) + (XP_STEP / 2) * (n - 1) * (n - 2);
}

export function levelForXp(xp: number) {
    const value = Number.isFinite(xp) ? Math.max(0, xp) : 0;
    let level = 1;
    while (level < LEVEL_CAP && xpToReachLevel(level + 1) <= value) level++;
    return level;
}

export function starsForXp(xp: number) {
    const over = (Number.isFinite(xp) ? xp : 0) - xpToReachLevel(LEVEL_CAP);
    return over > 0 ? Math.floor(over / STAR_XP) : 0;
}

export function tierForLevel(level: number) {
    let tier = 1;
    for (const key of [2, 3, 4]) if (level >= required(TIER_LEVELS[key], 'TIER_LEVELS[key]')) tier = key;
    return tier;
}

export function comboXp(multiplier: number) {
    const m = Math.min(5, Math.floor(multiplier) || 0);
    return m >= 2 ? required(COMBO_XP[m], 'COMBO_XP[m]') : 0;
}

// ---------------------------------------------------------------- Flow V4 records, medals, challenges
// Libre medals, per level, on the run score. Tuned on the deterministic bots of
// tests/journey-bots.mjs (real step(), 5 levels × seeds 11/2026/7, ≤ 15 min;
// progression.md « Benchmark »): hold-only 900–1 860 (median 900), crest rhythm
// 4 320–23 316 (median 9 140), crest + single flips 19 350–597 640 (median
// 179 680), expert multi-flips 16 170–927 305 (median 341 105).
//   bronze  2 000 : a held-dive run that survives ~2 km (V6: hold bot 4/15, human 15/15)
//   argent  8 000 : the crest rhythm (crest bot 14/15, hold 0/15)
//   or     50 000 : crest + tricks (singles 10/15, crest 0/15)
//   horizon 180 000 : the expert line (V6 late storm caps experts: ~5-6/15 expert)
// Medals are records (never lost) and unlock cosmetics only (no currency).
export const MEDALS = deepFreeze([
    { tier: 1, id: 'bronze', name: 'Bronze', score: 2000, xp: 30 },
    { tier: 2, id: 'silver', name: 'Argent', score: 8000, xp: 50 },
    { tier: 3, id: 'gold', name: 'Or', score: 50000, xp: 80 },
    { tier: 4, id: 'horizon', name: 'Horizon', score: 180000, xp: 120 },
]);
export const MEDAL_NAMES = deepFreeze(['', 'Bronze', 'Argent', 'Or', 'Horizon']);

// 0 = none, 1 bronze … 4 horizon.
export function medalForScore(score: unknown) {
    const value = Number(score) || 0;
    let tier = 0;
    for (const medal of MEDALS) if (value >= medal.score) tier = medal.tier;
    return tier;
}

// XP for skill, never for raw score (vision.md): a new score record on a level
// (beating a previous one) is a flat bonus, once per run.
export const RECORD_XP = 20;
// Run challenges (meta/Challenges.js): XP per challenge tier, plus a set bonus.
export const CHALLENGE_XP: Readonly<Record<number, number>> = deepFreeze({ 1: 15, 2: 25, 3: 35, 4: 50 });
export const CHALLENGE_SET_XP = 30;
