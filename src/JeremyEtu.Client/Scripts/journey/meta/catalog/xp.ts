// XP curve, medals, records, and XP of the run challenges.
import { deepFreeze } from '../../../shared/freeze.ts';
import type { Tier } from './missions.ts';

// ---------------------------------------------------------------- XP curve
const LEVEL_CAP = 20;
const XP_BASE = 200; // level 1 -> 2
const XP_STEP = 50; // + per level
const STAR_XP = 1000; // beyond the cap: one « étoile » per 1000 XP
export const XP_MAX = 1e9;
export const DISTANCE_XP_METERS = 25;
export const DISTANCE_XP_CAP = 80; // per run (= 2000 m), anti-AFK
const COMBO_XP: Readonly<Record<number, number>> = deepFreeze({ 2: 10, 3: 20, 4: 35, 5: 50 }); // best bank only
export const MISSION_XP: Readonly<Record<Tier, number>> = Object.freeze({ 1: 60, 2: 100, 3: 160, 4: 250 });
export const ECHO_XP_RATIO = 0.5;
export const MEMORY_XP = 30;
export const MISSION_SLOTS = 3;
export const HINT_IDLE_RUNS = 3;

/** From this level to the next one: 0 at the last. */
export const xpForLevel = (level: number) => (level >= LEVEL_CAP ? 0 : XP_BASE + XP_STEP * (level - 1));

/** From the start to this level: 200(n−1) + 25(n−1)(n−2). */
export const xpToReachLevel = (level: number) => XP_BASE * (level - 1) + (XP_STEP / 2) * (level - 1) * (level - 2);

export function levelForXp(xp: number) {
    let level = 1;
    while (level < LEVEL_CAP && xpToReachLevel(level + 1) <= xp) level++;
    return level;
}

export const starsForXp = (xp: number) => Math.max(0, Math.floor((xp - xpToReachLevel(LEVEL_CAP)) / STAR_XP));

export function tierForLevel(level: number): Tier {
    return level >= 12 ? 4 : level >= 7 ? 3 : level >= 3 ? 2 : 1;
}

export function comboXp(multiplier: number) {
    return COMBO_XP[multiplier] ?? 0;
}

// ---------------------------------------------------------------- Records, medals, challenges
// Libre medals, per level, on the run score. Tuned on the deterministic bots of
// tests/journey/bots (real step(), 5 levels × seeds 11/2026/7, ≤ 15 min): hold-only 900–1 860 (median 900), crest rhythm
// 4 320–23 316 (median 9 140), crest + single flips 19 350–597 640 (median
// 179 680), expert multi-flips 16 170–927 305 (median 341 105).
//   bronze  2 000 : a held-dive run that survives ~2 km (hold bot 4/15, human 15/15)
//   argent  8 000 : the crest rhythm (crest bot 14/15, hold 0/15)
//   or     50 000 : crest + tricks (singles 10/15, crest 0/15)
//   horizon 180 000 : the expert line (the late storm caps experts: ~5-6/15 expert)
// Medals are records (never lost) and unlock cosmetics only (no currency).
export const MEDALS = deepFreeze([
    { tier: 1, name: 'Bronze', score: 2000, xp: 30 },
    { tier: 2, name: 'Argent', score: 8000, xp: 50 },
    { tier: 3, name: 'Or', score: 50000, xp: 80 },
    { tier: 4, name: 'Horizon', score: 180000, xp: 120 },
]);

/** 0 when the score earns none. */
export const medalForScore = (score: number) => MEDALS.filter((medal) => score >= medal.score).length;

/** Null for tier 0. */
export function medalOf(tier: number) {
    const medal = MEDALS.find((each) => each.tier === tier);
    return medal ? { tier, name: medal.name } : null;
}

// XP for skill, never for raw score: a new score record on a level
// (beating a previous one) is a flat bonus, once per run.
export const RECORD_XP = 20;
// Run challenges (meta/challenges.ts): XP per challenge tier, plus a set bonus.
export const CHALLENGE_XP: Readonly<Record<Tier, number>> = Object.freeze({ 1: 15, 2: 25, 3: 35, 4: 50 });
export const CHALLENGE_SET_XP = 30;
