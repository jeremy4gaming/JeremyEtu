// Horizons 2.0 meta catalog (H2-008): frozen data only, plus the XP curve.
// Missions, cosmetic unlockables, achievements, biome unlock rules and story
// chapters. Original French names and texts. No I/O, no mutable state.
//
// Feature flags: shipped mechanics (grind + cadence, grab, glide, and since
// Horizons 3.0 Flow V2 the obstacles of the seeded terrain, since Flow V4 the
// back flip « salto arrière » of V3) and the Voyage mode are ON by default. Every mission/achievement/unlockable that
// `requires` a disabled flag is hidden (never drawn, never listed, never
// granted) until the flag is enabled.
//
// Thresholds are tuned against the gameplay numbers (R4, progression.md):
// spin 7.4 rad/s after 0.23 s of air, so a clean double needs ≥ 1.86 s of air
// (charged jumps from the passage deck, or one turn kept through a thermal) and
// a triple needs 2.71 s, which no line reaches: no goal asks for 3 turns.
// Rails are 12–28 u (parapets up to 36–44 u in the ruins), glides last ~4–7 s
// (≥ 8 s with a good line), speed:peak only reports 16, 20 and 24 m/s.

function deepFreeze<T>(value: T): T {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
    }
    return value;
}

// ---------------------------------------------------------------- flags
export const DEFAULT_FEATURES = deepFreeze({
    grind: true, // Chant de pierre (grind + cadence), mechanics.md §3.1
    grab: true, // Saisie + variété, mechanics.md §3.2
    glide: true, // Souffles + aile, mechanics.md §3.3
    obstacles: true, // Obstacles lisibles (Flow V2: rocks / pillars of the seeded terrain, obstacle:clear / :hit)
    reverse: true, // Flow V4: the V3 back flip (trick kind 'flip', direction 'back'), counted as kind 'reverse'
    voyage: true, // story mode (chapters, memories)
});

export type FeatureFlags = Record<string, boolean | undefined>;

export function resolveFeatures(
    overrides: Record<string, unknown> | null | undefined
): Readonly<typeof DEFAULT_FEATURES> {
    const features = { ...DEFAULT_FEATURES };
    if (overrides && typeof overrides === 'object') {
        for (const key of Object.keys(DEFAULT_FEATURES) as (keyof typeof DEFAULT_FEATURES)[]) {
            if (typeof overrides[key] === 'boolean') features[key] = overrides[key];
        }
    }
    return Object.freeze(features);
}

export function featuresAllow(
    requires: readonly string[] | null | undefined,
    features: FeatureFlags | null | undefined
) {
    if (!requires || requires.length === 0) return true;
    for (let i = 0; i < requires.length; i++) if (!features?.[requires[i]]) return false;
    return true;
}

// Trick definition widened by the director (vision.md): flip, grab, grind
// entered from the air, grind cadence. 'reverse' (« Contre-salto ») is the V3
// back flip: Simulation emits `trick {kind: 'flip', direction: 'back'}` and the
// reducer maps it to this kind (Progression.trickKindOf, Flow V4).
export const TRICK_KINDS = deepFreeze([
    { kind: 'flip', name: 'Salto', requires: [] },
    { kind: 'grab', name: 'Saisie', requires: ['grab'] },
    { kind: 'grind', name: 'Chant de pierre', requires: ['grind'] },
    { kind: 'cadence', name: 'Cadence', requires: ['grind'] },
    { kind: 'reverse', name: 'Salto arrière', requires: ['reverse'] },
]);

export function enabledTrickKinds(features: FeatureFlags | null | undefined) {
    return TRICK_KINDS.filter((entry) => featuresAllow(entry.requires, features)).map((entry) => entry.kind);
}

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
    for (const key of [2, 3, 4]) if (level >= TIER_LEVELS[key]) tier = key;
    return tier;
}

export function comboXp(multiplier: number) {
    const m = Math.min(5, Math.floor(multiplier) || 0);
    return m >= 2 ? COMBO_XP[m] : 0;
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

// ---------------------------------------------------------------- biomes
export const LEVEL_IDS = deepFreeze({
    dunes: 'aube-des-dunes',
    canyon: 'les-falaises-roses',
    oasis: 'jardins-du-ciel',
    ruins: 'arches-de-lune',
    finale: 'aube-retrouvee',
});

// Unlock (Libre / Zen): always, OR a story chapter, OR a single-run distance
// in the previous biome. Grandfathering: any best > 0 in an original biome
// unlocks it and every earlier one. The finale is story-exclusive.
export const BIOMES = deepFreeze([
    {
        levelId: LEVEL_IDS.dunes,
        order: 1,
        original: true,
        name: "L'aube des dunes",
        always: true,
        hint: 'Toujours ouvert.',
    },
    {
        levelId: LEVEL_IDS.canyon,
        order: 2,
        original: true,
        name: 'Les falaises roses',
        chapter: 'ch1',
        distanceIn: { levelId: LEVEL_IDS.dunes, meters: 1200 },
        hint: "Chapitre I, ou 1200 m d'une traite dans L'aube des dunes.",
    },
    {
        levelId: LEVEL_IDS.oasis,
        order: 3,
        original: true,
        name: 'Les jardins du ciel',
        chapter: 'ch2',
        distanceIn: { levelId: LEVEL_IDS.canyon, meters: 1200 },
        hint: "Chapitre II, ou 1200 m d'une traite dans Les falaises roses.",
    },
    {
        levelId: LEVEL_IDS.ruins,
        order: 4,
        original: true,
        name: 'Les arches de lune',
        chapter: 'ch3',
        distanceIn: { levelId: LEVEL_IDS.oasis, meters: 1200 },
        hint: "Chapitre III, ou 1200 m d'une traite dans Les jardins du ciel.",
    },
    {
        levelId: LEVEL_IDS.finale,
        order: 5,
        original: false,
        name: "L'aube retrouvée",
        ending: true,
        requires: ['voyage'],
        hint: 'Au bout du Voyage.',
    },
]);

export const ORIGINAL_LEVEL_IDS = deepFreeze(BIOMES.filter((b) => b.original).map((b) => b.levelId));

export function biomeById(levelId: string) {
    return BIOMES.find((biome) => biome.levelId === levelId) ?? null;
}

// ---------------------------------------------------------------- missions
// Goal shape (shared by missions and event achievements):
//   on: event type (or '*'), where: field matcher ({field: value | [values] | {min,max}}),
//   eval: 'count' | 'max' | 'distinct' | 'cleanDistance' | 'streak' | 'sequence' | 'perBiome',
//   target, field (max/distinct/sum), sum (count adds payload[sum] instead of 1),
//   faults (cleanDistance), steps + within seconds (sequence).
const FALL = { type: 'wipeout' };
const HARD_LANDING = { type: 'landing', where: { kind: 'difficult' } };

export const MISSIONS = deepFreeze([
    // Tier I — first descents: one verb each, reachable without prior skill.
    {
        id: 'M01',
        tier: 1,
        scope: 'run',
        text: 'Réussir 3 figures propres',
        goal: { on: 'trick', eval: 'count', target: 3 },
        hint: "Maintenez en l'air pour tourner, relâchez quand la planche revient à plat.",
    },
    {
        id: 'M02',
        tier: 1,
        scope: 'run',
        text: 'Prendre le passage haut 2 fois',
        goal: { on: 'route:enter', where: { route: 'skyway' }, eval: 'count', target: 2 },
        hint: "Laissez rouler sans appuyer : la rampe vous monte d'elle-même.",
    },
    {
        id: 'M03',
        tier: 1,
        scope: 'run',
        text: 'Ramasser 20 éclats',
        goal: { on: 'pickup', eval: 'count', target: 20 },
        hint: "Suivez les lignes d'éclats : elles dessinent la bonne trajectoire.",
    },
    {
        id: 'M04',
        tier: 1,
        scope: 'run',
        text: 'Encaisser un combo ×2',
        goal: { on: 'combo:bank', where: { multiplier: { min: 2 } }, eval: 'count', target: 1 },
        hint: "Une figure propre ouvre la chaîne : laissez-la s'encaisser au sol.",
    },
    {
        id: 'M05',
        tier: 1,
        scope: 'run',
        text: 'Filer 2 fois par le passage bas',
        goal: { on: 'route:enter', where: { route: 'ground', via: 'keptLow' }, eval: 'count', target: 2 },
        hint: "Sautez juste avant la rampe, ou gardez l'appui : vous passez dessous.",
    },
    // speed:peak only reports the 16 / 20 / 24 m/s crossings. Passive riding
    // peaks at 13–16 m/s; one or two clean landings (+2 m/s each) reach 16.
    {
        id: 'M06',
        tier: 1,
        scope: 'run',
        text: 'Atteindre 16 m/s',
        goal: { on: 'speed:peak', eval: 'max', field: 'speed', target: 16 },
        hint: "Laissez filer dans les pentes : chaque réception propre relance l'élan.",
    },
    {
        id: 'M07',
        tier: 1,
        scope: 'run',
        text: "L'aube des dunes : parcourir 1000 m",
        biome: LEVEL_IDS.dunes,
        goal: { on: 'distance', eval: 'max', field: 'meters', target: 1000 },
        hint: 'Une descente tranquille suffit : laissez-vous porter.',
    },
    // Tier II — one line per mechanic.
    // Flow V4: the 3 defis are now the run challenges drawn per Libre run (bits 1, 2, 4 = slots).
    {
        id: 'M08',
        tier: 2,
        scope: 'run',
        text: 'Les 3 défis de course en une descente',
        reward: 'S5',
        goal: { on: 'mastery:complete', eval: 'distinct', field: 'flag', target: 3 },
        hint: 'En Libre, les trois défis tirés au départ : lisez-les avant de partir.',
    },
    {
        id: 'M09',
        tier: 2,
        scope: 'run',
        text: 'Réussir un double tour propre',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 } }, eval: 'count', target: 1 },
        hint: 'Chargez à fond depuis le passage haut, puis tournez tôt.',
    },
    {
        id: 'M10',
        tier: 2,
        scope: 'run',
        text: "Cueillir les 5 éclats hauts d'un même passage",
        goal: { on: 'act:end', where: { highTaken: { min: 5 } }, eval: 'count', target: 1 },
        hint: 'Sur le passage haut, de petits sauts cueillent les éclats perchés.',
    },
    // ×3 = 6 links: salto (2 + variety) + saisie (1 + variety) + one shard.
    {
        id: 'M11',
        tier: 2,
        scope: 'run',
        text: 'Encaisser un combo ×3',
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'count', target: 1 },
        hint: 'Salto et saisie sur un même saut, puis un éclat, sans traîner au sol.',
    },
    {
        id: 'M12',
        tier: 2,
        scope: 'run',
        text: 'Les falaises roses : 3 figures sur le passage haut',
        biome: LEVEL_IDS.canyon,
        goal: { on: 'trick', where: { route: 'skyway' }, eval: 'count', target: 3 },
        hint: 'Le passage est long : deux sauts y tiennent.',
    },
    {
        id: 'M13',
        tier: 2,
        scope: 'run',
        text: 'Les jardins du ciel : 8 éclats du passage bas',
        biome: LEVEL_IDS.oasis,
        goal: { on: 'pickup', where: { kind: 'low' }, eval: 'count', target: 8 },
        hint: 'Sautez avant la rampe : les éclats bas vous attendent dessous.',
    },
    {
        id: 'M14',
        tier: 2,
        scope: 'run',
        text: 'Les arches de lune : 1500 m sans chute',
        biome: LEVEL_IDS.ruins,
        reward: 'B3',
        goal: { on: '*', eval: 'cleanDistance', faults: [FALL], target: 1500 },
        hint: 'Ne forcez pas le dernier tour : une réception sûre vaut mieux.',
    },
    {
        id: 'M15',
        tier: 2,
        scope: 'cumul',
        text: 'Voyage : retrouver 4 souvenirs',
        requires: ['voyage'],
        goal: { on: 'memory:found', eval: 'distinct', field: 'memoryId', target: 4 },
        hint: 'Les souvenirs se cachent sur les lignes risquées.',
    },
    // Rails: 1–2 per act from act 1 (grind:start fires on every latch).
    {
        id: 'M16',
        tier: 2,
        scope: 'run',
        text: 'Glisser sur 3 pierres différentes',
        requires: ['grind'],
        goal: { on: 'grind:start', eval: 'distinct', field: 'railId', target: 3 },
        hint: 'Retombez à plat sur une pierre : la glisse est automatique.',
    },
    // Thermals from act 3 (~720 m); one glide lasts ~4–7 s, so 10 s ≈ two souffles.
    {
        id: 'M17',
        tier: 2,
        scope: 'run',
        text: 'Planer 10 s au total',
        requires: ['glide'],
        goal: { on: 'glide:end', eval: 'count', sum: 'seconds', target: 10 },
        hint: "Dans une colonne de souffle, appuyez à nouveau pour ouvrir l'aile, et gardez l'appui.",
    },
    {
        id: 'M18',
        tier: 2,
        scope: 'run',
        text: 'Franchir 6 obstacles sans les toucher',
        requires: ['obstacles'],
        goal: { on: 'obstacle:clear', eval: 'count', target: 6 },
        hint: 'Un petit saut suffit : sautez tôt, la montée vous protège.',
    },
    {
        id: 'M19',
        tier: 2,
        scope: 'run',
        text: 'Réussir 3 types de figures',
        requires: ['grab', 'grind'],
        goal: { on: 'trick', eval: 'distinct', field: 'kind', target: 3 },
        hint: 'Salto, saisie, glisse : variez, la chaîne grandit plus vite.',
    },
    // Tier III — combine two verbs.
    // ×4 = 9 links: the full line salto → glisse → cadence → saisie.
    {
        id: 'M20',
        tier: 3,
        scope: 'run',
        text: 'Encaisser un combo ×4',
        reward: 'T3',
        goal: { on: 'combo:bank', where: { multiplier: { min: 4 } }, eval: 'count', target: 1 },
        hint: 'Salto, glisse, cadence, saisie : variez sans laisser la chaîne retomber.',
    },
    // Deck to deck: ~10–17 % of charged launches from the deck give 1.86 s of air, in every act.
    {
        id: 'M21',
        tier: 3,
        scope: 'run',
        text: 'Poser un double tour sur le passage haut',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 }, route: 'skyway' }, eval: 'count', target: 1 },
        hint: "Chargez à fond au début du passage : il reste de la place pour s'y reposer.",
    },
    {
        id: 'M22',
        tier: 3,
        scope: 'run',
        text: '2500 m sans réception difficile ni chute',
        goal: { on: '*', eval: 'cleanDistance', faults: [FALL, HARD_LANDING], target: 2500 },
        hint: 'Relâchez tôt : une planche bien à plat ne ment jamais.',
    },
    {
        id: 'M23',
        tier: 3,
        scope: 'run',
        text: 'Passage haut 4 actes de suite, une figure à chaque fois',
        goal: { on: 'act:end', where: { skyway: true, skywayTricks: { min: 1 } }, eval: 'streak', target: 4 },
        hint: 'Une figure au-dessus du passage, puis la rampe suivante.',
    },
    {
        id: 'M24',
        tier: 3,
        scope: 'run',
        text: "Se relever d'une chute et réussir une figure en moins de 5 s",
        goal: {
            on: 'wipeout',
            eval: 'sequence',
            steps: [{ type: 'wipeout' }, { type: 'trick' }],
            within: 5,
            target: 1,
        },
        hint: 'Après la chute, rechargez aussitôt le prochain saut.',
    },
    {
        id: 'M25',
        tier: 3,
        scope: 'run',
        text: 'Enchaîner glisse, figure et réception propre',
        requires: ['grind'],
        reward: 'O3',
        goal: {
            on: 'grind:end',
            eval: 'sequence',
            steps: [{ type: 'grind:end' }, { type: 'landing', where: { kind: 'clean' } }],
            within: 4,
            target: 1,
        },
        hint: 'Quittez la pierre d\u2019un saut, puis une saisie ou un salto avant le sol.',
    },
    {
        id: 'M26',
        tier: 3,
        scope: 'run',
        text: 'Planer par-dessus un obstacle',
        requires: ['glide', 'obstacles'],
        goal: { on: 'obstacle:clear', where: { method: 'glide' }, eval: 'count', target: 1 },
        hint: 'Un souffle précède parfois une colonne tombée.',
    },
    {
        id: 'M27',
        tier: 3,
        scope: 'run',
        text: 'Les jardins du ciel : encaisser ×3 deux fois',
        biome: LEVEL_IDS.oasis,
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'count', target: 2 },
        hint: 'Les jardins sont doux : prenez le temps de relancer la chaîne.',
    },
    // Tier IV — mastery.
    {
        id: 'M28',
        tier: 4,
        scope: 'run',
        text: 'Encaisser un combo ×5',
        reward: 'B5',
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 1 },
        hint: 'Chaque nouveau type de figure ajoute un maillon : variez.',
    },
    // R4: was « triple tour propre » (2.71 s of air: unreachable). Same id and
    // reward; the wing keeps completed turns, so a double through a thermal
    // (turn, wing, fold past the column, turn) exists in most thermal acts.
    {
        id: 'M29',
        tier: 4,
        scope: 'run',
        text: "Poser un double tour en repliant l'aile en vol",
        requires: ['glide'],
        reward: 'S8',
        goal: {
            on: 'glide:end',
            eval: 'sequence',
            steps: [{ type: 'glide:end' }, { type: 'trick', where: { kind: 'flip', turns: { min: 2 } } }],
            within: 2,
            target: 1,
        },
        hint: "Un tour avant le souffle, l'aile pour monter, repliez-la à la sortie et finissez le second tour.",
    },
    {
        id: 'M30',
        tier: 4,
        scope: 'cumul',
        text: 'Encaisser ×3 dans chaque horizon',
        reward: 'T4',
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'perBiome', target: 4 },
        hint: 'Un ×3 par horizon : dunes, falaises, jardins, arches.',
    },
    // Flow V4 — the V3 verbs (multi-flips, back flip, Flow, chasms, « au ras », the storm).
    // `mode`: the mission only progresses in that mode (the storm is Libre only).
    // `eval: 'time'`: seconds since the start of the run (read from every event's t).
    {
        id: 'M31',
        tier: 1,
        scope: 'run',
        text: 'Réussir un salto arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 1 },
        hint: "Sautez, attendez le sommet, puis maintenez : la planche tourne vers l'arrière.",
    },
    {
        id: 'M32',
        tier: 1,
        scope: 'run',
        text: 'Libre : tenir 3 minutes face à la tempête',
        mode: 'libre',
        goal: { on: '*', eval: 'time', target: 180 },
        hint: 'Plongez dans les descentes, sautez aux crêtes : la vitesse garde la tempête à distance.',
    },
    {
        id: 'M33',
        tier: 2,
        scope: 'run',
        text: 'Entrer 2 fois en Flow',
        goal: { on: 'flow:start', eval: 'count', target: 2 },
        hint: 'Figures variées et réceptions propres remplissent la jauge : à ras bord, le Flow part.',
    },
    {
        id: 'M34',
        tier: 2,
        scope: 'run',
        text: 'Franchir 5 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 5 },
        hint: 'Gardez l’appui dans la pente et relâchez au bord : le ravin passe dessous.',
    },
    {
        id: 'M35',
        tier: 3,
        scope: 'run',
        text: 'Réussir un triple salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 1 },
        hint: 'Un envol parfait au sommet d’un tremplin, et tournez dès le départ.',
    },
    {
        id: 'M36',
        tier: 3,
        scope: 'run',
        text: 'Réussir un double salto arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back', turns: { min: 2 } }, eval: 'count', target: 1 },
        hint: 'Il faut un grand saut : lancez la rotation juste après le sommet.',
    },
    {
        id: 'M37',
        tier: 3,
        scope: 'run',
        text: 'Deux passages « au ras » en une course',
        requires: ['obstacles'],
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 2 },
        hint: 'Frôlez un rocher, ou posez-vous juste après la lèvre d’un ravin.',
    },
    {
        id: 'M38',
        tier: 3,
        scope: 'run',
        text: 'Rester 30 s en Flow en une course',
        goal: { on: 'flow:end', eval: 'count', sum: 'seconds', target: 30 },
        hint: 'En Flow, chaque figure le prolonge : ne relâchez pas la cadence.',
    },
    {
        id: 'M39',
        tier: 2,
        scope: 'cumul',
        text: 'Réussir 10 défis de course',
        goal: { on: 'mastery:complete', eval: 'count', target: 10 },
        hint: 'Trois défis nouveaux à chaque course, en mode Libre.',
    },
    {
        id: 'M40',
        tier: 4,
        scope: 'run',
        text: 'Réussir un quadruple salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 4 } }, eval: 'count', target: 1 },
        hint: 'En Flow, la vitesse porte plus haut : un tremplin parfait, et tournez tout du long.',
    },
    {
        id: 'M41',
        tier: 4,
        scope: 'run',
        text: 'Libre : tenir 10 minutes face à la tempête',
        mode: 'libre',
        goal: { on: '*', eval: 'time', target: 600 },
        hint: 'Le Flow repousse la tempête bien plus loin qu’une figure seule.',
    },
]);

export const SCOPE_LABELS = deepFreeze({ run: 'EN UNE DESCENTE', cumul: 'AU FIL DES VOYAGES' });

export function missionById(id: string) {
    return MISSIONS.find((mission) => mission.id === id) ?? null;
}

const MECHANIC_FLAGS = ['grind', 'grab', 'glide', 'obstacles', 'reverse'];
export function isMechanicMission(mission: { requires?: readonly string[] }) {
    return (mission.requires ?? []).some((flag) => MECHANIC_FLAGS.includes(flag));
}

// ---------------------------------------------------------------- cosmetics
// source: { type: 'default' | 'level' | 'mission' | 'chapter' | 'ending' | 'memories' | 'achievement', ... }
// fallback: alternative source used while the primary one is feature-gated.
// color: suggested tint (ArtDirection review pending); null = current look.
export const COSMETIC_SLOTS = deepFreeze(['outfit', 'board', 'scarf', 'trail']);

export const COSMETICS = deepFreeze([
    { id: 'S0', slot: 'scarf', name: 'Couleur du biome', color: null, source: { type: 'default' } },
    {
        id: 'S1',
        slot: 'scarf',
        name: "Fil d'aube",
        color: '#f7c9a0',
        source: { type: 'chapter', id: 'ch1' },
        requires: ['voyage'],
    },
    { id: 'S2', slot: 'scarf', name: 'Rose des falaises', color: '#e58a93', source: { type: 'level', level: 2 } },
    { id: 'S3', slot: 'scarf', name: 'Vert des sources', color: '#7fc0a2', source: { type: 'level', level: 4 } },
    { id: 'S4', slot: 'scarf', name: 'Indigo', color: '#4b4f9e', source: { type: 'level', level: 6 } },
    { id: 'S5', slot: 'scarf', name: 'Lanterne', color: '#ffb54d', source: { type: 'mission', id: 'M08' } },
    { id: 'S6', slot: 'scarf', name: 'Ivoire', color: '#f3ecd9', source: { type: 'level', level: 9 } },
    {
        id: 'S7',
        slot: 'scarf',
        name: 'Aurore',
        color: '#ff9d7a',
        source: { type: 'chapter', id: 'ch5' },
        requires: ['voyage'],
    },
    { id: 'S8', slot: 'scarf', name: 'Encre de nuit', color: '#1d2340', source: { type: 'mission', id: 'M29' } },
    { id: 'S9', slot: 'scarf', name: 'Cuivre', color: '#b8683d', source: { type: 'level', level: 13 } },
    { id: 'S10', slot: 'scarf', name: 'Soie de lune', color: '#c9c6ee', source: { type: 'level', level: 17 } },
    { id: 'B0', slot: 'board', name: 'Planche du village', color: null, source: { type: 'default' } },
    {
        id: 'B1',
        slot: 'board',
        name: 'Grès',
        color: '#c98a64',
        source: { type: 'chapter', id: 'ch2' },
        requires: ['voyage'],
    },
    { id: 'B2', slot: 'board', name: 'Cèdre clair', color: '#d9b48a', source: { type: 'level', level: 3 } },
    { id: 'B3', slot: 'board', name: 'Laiton', color: '#c9a24a', source: { type: 'mission', id: 'M14' } },
    { id: 'B4', slot: 'board', name: 'Obsidienne', color: '#2a2530', source: { type: 'level', level: 11 } },
    { id: 'B5', slot: 'board', name: 'Nacre', color: '#e8e4f0', source: { type: 'mission', id: 'M28' } },
    { id: 'B6', slot: 'board', name: 'Sablier', color: '#e0c28f', source: { type: 'level', level: 19 } },
    { id: 'T0', slot: 'trail', name: 'Sable', color: null, source: { type: 'default' } },
    {
        id: 'T1',
        slot: 'trail',
        name: 'Lucioles',
        color: '#e8f59a',
        source: { type: 'chapter', id: 'ch3' },
        requires: ['voyage'],
    },
    { id: 'T2', slot: 'trail', name: 'Pétales', color: '#f4b6c8', source: { type: 'level', level: 7 } },
    { id: 'T3', slot: 'trail', name: 'Braises', color: '#ff7a3d', source: { type: 'mission', id: 'M20' } },
    { id: 'T4', slot: 'trail', name: "Poussière d'étoiles", color: '#dfe6ff', source: { type: 'mission', id: 'M30' } },
    {
        id: 'T5',
        slot: 'trail',
        name: 'Souvenirs',
        color: '#f2d9b0',
        source: { type: 'memories' },
        requires: ['voyage'],
    },
    { id: 'T6', slot: 'trail', name: 'Aube nouvelle', color: '#ffd9a8', source: { type: 'achievement', id: 'A20' } },
    { id: 'O0', slot: 'outfit', name: 'Manteau de route', color: null, source: { type: 'default' } },
    {
        id: 'O1',
        slot: 'outfit',
        name: 'Veilleuse',
        color: '#5a6a9c',
        source: { type: 'chapter', id: 'ch4' },
        requires: ['voyage'],
    },
    { id: 'O2', slot: 'outfit', name: 'Caravanière', color: '#b5774e', source: { type: 'level', level: 5 } },
    {
        id: 'O3',
        slot: 'outfit',
        name: 'Cartographe',
        color: '#6f8a6a',
        source: { type: 'mission', id: 'M25' },
        fallback: { type: 'level', level: 10 },
    },
    {
        id: 'O4',
        slot: 'outfit',
        name: 'Ysé — la clochette',
        color: '#d8a95b',
        source: { type: 'ending' },
        requires: ['voyage'],
    },
    { id: 'O5', slot: 'outfit', name: 'Enfant du vent', color: '#9fc3d6', source: { type: 'level', level: 15 } },
    {
        id: 'O6',
        slot: 'outfit',
        name: 'Répertoire',
        color: '#8d6fb0',
        source: { type: 'achievement', id: 'A19' },
        requires: ['grab', 'grind'],
    },
    // Flow V4 — medals (Libre records, `medal`: at least `tier` on `count` levels) and stars (past level 20).
    { id: 'T7', slot: 'trail', name: 'Or du couchant', color: '#ffc861', source: { type: 'medal', tier: 3, count: 1 } },
    {
        id: 'B8',
        slot: 'board',
        name: 'Argent des crêtes',
        color: '#cfd6e0',
        source: { type: 'medal', tier: 2, count: 3 },
    },
    { id: 'S13', slot: 'scarf', name: 'Quatre vents', color: '#e9b04f', source: { type: 'medal', tier: 3, count: 4 } },
    { id: 'O8', slot: 'outfit', name: 'Tempêtière', color: '#a36a4a', source: { type: 'medal', tier: 4, count: 1 } },
    { id: 'S11', slot: 'scarf', name: 'Voie lactée', color: '#d8def7', source: { type: 'stars', stars: 5 } },
    { id: 'B7', slot: 'board', name: 'Météore', color: '#6d6f8c', source: { type: 'stars', stars: 15 } },
    { id: 'O7', slot: 'outfit', name: "Manteau d'étoiles", color: '#2e3563', source: { type: 'stars', stars: 25 } },
    { id: 'T8', slot: 'trail', name: 'Queue de comète', color: '#bfe3ff', source: { type: 'stars', stars: 35 } },
    { id: 'S12', slot: 'scarf', name: 'Nuit claire', color: '#8fa0d8', source: { type: 'stars', stars: 45 } },
]);

export const DEFAULT_EQUIPPED = deepFreeze({ outfit: 'O0', board: 'B0', scarf: 'S0', trail: 'T0' });

export function cosmeticById(id: string) {
    return COSMETICS.find((item) => item.id === id) ?? null;
}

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
    let title = TITLES[0].name;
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

// ---------------------------------------------------------------- achievements
// Either `goal` (in-run events, same evaluators as missions) or `meta`
// (evaluated on persistent data at run end / load). XP: 50 standard, 100 hard.
export const ACHIEVEMENTS = deepFreeze([
    {
        id: 'A01',
        name: 'Premier envol',
        text: 'Réussir un premier salto propre.',
        xp: 50,
        goal: { on: 'trick', where: { kind: 'flip' }, eval: 'count', target: 1 },
    },
    {
        id: 'A02',
        name: 'Deux fois le ciel',
        text: 'Réussir un double tour propre.',
        xp: 50,
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 } }, eval: 'count', target: 1 },
    },
    // R4: was « triple tour propre » (unreachable, see the header). A grab tap
    // then two turns on the same jump: flip and grab tricks share one landing (same t).
    {
        id: 'A03',
        name: 'Vertige tranquille',
        text: 'Saisir, puis poser un double tour sur le même saut.',
        xp: 100,
        requires: ['grab'],
        goal: {
            on: 'trick',
            eval: 'sequence',
            steps: [
                { type: 'trick', where: { kind: 'flip', turns: { min: 2 } } },
                { type: 'trick', where: { kind: 'grab' } },
            ],
            within: 0.05,
            target: 1,
        },
    },
    {
        id: 'A04',
        name: 'Fil tendu',
        text: 'Encaisser un combo ×3.',
        xp: 50,
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A05',
        name: 'Constellation',
        text: 'Encaisser un combo ×5.',
        xp: 100,
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A06',
        name: 'Sans une chute',
        text: '1500 m sans réception difficile ni chute.',
        xp: 100,
        goal: { on: '*', eval: 'cleanDistance', faults: [FALL, HARD_LANDING], target: 1500 },
    },
    {
        id: 'A07',
        name: 'Chemin des crêtes',
        text: 'Prendre le passage haut 5 actes de suite.',
        xp: 50,
        goal: { on: 'act:end', where: { skyway: true }, eval: 'streak', target: 5 },
    },
    {
        id: 'A08',
        name: 'Chemin des creux',
        text: 'Passage bas 5 actes de suite, tous ses éclats cueillis.',
        xp: 50,
        goal: { on: 'act:end', where: { skyway: false, lowComplete: true }, eval: 'streak', target: 5 },
    },
    {
        id: 'A09',
        name: 'Quatre horizons',
        text: '2000 m dans chacun des quatre horizons.',
        xp: 100,
        meta: { kind: 'bestAll', meters: 2000 },
    },
    {
        id: 'A10',
        name: 'Maîtrise des mondes',
        text: 'Les trois défis de course en une descente, dans chaque horizon.',
        xp: 100,
        meta: { kind: 'masteryAll' },
    },
    {
        id: 'A11',
        name: 'Relevé',
        text: 'Réussir une figure moins de 5 s après une chute.',
        xp: 50,
        goal: {
            on: 'wipeout',
            eval: 'sequence',
            steps: [{ type: 'wipeout' }, { type: 'trick' }],
            within: 5,
            target: 1,
        },
    },
    {
        id: 'A12',
        name: 'Pas de côté',
        text: 'Réussir une figure sous le passage haut, par le bas.',
        xp: 50,
        goal: { on: 'trick', where: { route: 'ground', inPassage: true }, eval: 'count', target: 1 },
    },
    {
        id: 'A13',
        name: 'Le vent se lève',
        text: 'Achever le chapitre I.',
        xp: 50,
        requires: ['voyage'],
        meta: { kind: 'chapter', id: 'ch1' },
    },
    {
        id: 'A14',
        name: 'Voyage accompli',
        text: 'Voir la fin du Voyage.',
        xp: 100,
        requires: ['voyage'],
        meta: { kind: 'ending' },
    },
    {
        id: 'A15',
        name: 'Mémoire entière',
        text: 'Retrouver les quinze souvenirs.',
        xp: 100,
        requires: ['voyage'],
        meta: { kind: 'memoriesAll' },
    },
    // Zen awards nothing (vision.md): recognition only, 0 XP, revealed afterwards in the Carnet.
    {
        id: 'A16',
        name: 'Silence',
        text: '10 minutes en Zen, au total.',
        xp: 0,
        hidden: true,
        meta: { kind: 'zenSeconds', seconds: 600 },
    },
    // R4: was 40 m (no rail is long enough outside one 44 u ruins parapet). 20 m
    // needs a 24–28 u rail (common in the ruins, rarer elsewhere) taken from its first joint.
    {
        id: 'A17',
        name: "Fil d'argent",
        text: 'Glisser 20 m sans quitter la pierre.',
        xp: 50,
        requires: ['grind'],
        goal: { on: 'grind:end', where: { length: { min: 20 } }, eval: 'count', target: 1 },
    },
    // Canonical glides: median ~6 s, 4–18 % ≥ 8 s depending on the biome (enter low and slow).
    {
        id: 'A18',
        name: 'Porté par le vent',
        text: 'Planer 8 s d\u2019un seul souffle.',
        xp: 50,
        requires: ['glide'],
        goal: { on: 'glide:end', where: { seconds: { min: 8 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A19',
        name: 'Répertoire',
        text: 'Réussir chaque type de figure : salto, salto arrière, saisie, glisse, cadence.',
        xp: 100,
        requires: ['grab', 'grind'],
        meta: { kind: 'trickKinds' },
    },
    {
        id: 'A20',
        name: 'Voyageur accompli',
        text: 'Atteindre le niveau 20.',
        xp: 0,
        meta: { kind: 'level', level: 20 },
    },
    // Flow V4 — the V3 verbs. Meta kinds: 'medal' (a medal tier on any Libre level),
    // 'lifetime' (a persistent counter of save.lifetime reaches `value`).
    {
        id: 'A21',
        name: 'Trois fois le ciel',
        text: 'Réussir un triple salto.',
        xp: 50,
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A22',
        name: 'Toupie des sables',
        text: 'Réussir un quadruple salto.',
        xp: 100,
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 4 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A23',
        name: 'Contre-salto',
        text: 'Réussir un salto arrière.',
        xp: 50,
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 1 },
    },
    {
        id: 'A24',
        name: 'Dans le flow',
        text: 'Entrer en Flow pour la première fois.',
        xp: 50,
        goal: { on: 'flow:start', eval: 'count', target: 1 },
    },
    {
        id: 'A25',
        name: "L'œil du cyclone",
        text: 'Libre : tenir 10 minutes face à la tempête.',
        xp: 100,
        mode: 'libre',
        goal: { on: '*', eval: 'time', target: 600 },
    },
    {
        id: 'A26',
        name: 'Au ras du monde',
        text: 'Trois passages « au ras » en une course.',
        xp: 100,
        requires: ['obstacles'],
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 3 },
    },
    {
        id: 'A27',
        name: 'Sauteur de ravins',
        text: 'Franchir 12 ravins en une course.',
        xp: 50,
        goal: { on: 'gap:clear', eval: 'count', target: 12 },
    },
    {
        id: 'A28',
        name: 'Tempête apprivoisée',
        text: 'Obtenir une médaille Horizon.',
        xp: 100,
        meta: { kind: 'medal', tier: 4 },
    },
    {
        id: 'A29',
        name: 'Coureur de défis',
        text: 'Réussir les trois défis d’une course, cinq fois.',
        xp: 50,
        meta: { kind: 'lifetime', key: 'challengeSets', value: 5 },
    },
]);

export function achievementById(id: string) {
    return ACHIEVEMENTS.find((entry) => entry.id === id) ?? null;
}

// ---------------------------------------------------------------- story (Voyage)
// Chapter lengths are whole acts (240 m); beats are `{ act, local }` crossings
// checked by Simulation (R3), which emits `chapter:beat`. Memory placement is
// LevelDesign's (R3): only the count lives here. `introduces` (chapter select)
// echoes what the chapter asks for (Story.js MEMORY_PLANS): every mechanic
// already exists from chapter I, each chapter puts one in the spotlight.
export const STORY = deepFreeze({
    heroine: 'Ysé',
    premise: [
        "Au village d'Ysé, le vent qui portait les caravanes de sable s'est tu la saison où sa grand-mère est partie.",
        'On raconte que la lumière s\u2019est brisée en éclats le long des anciennes routes, et que les Veilleurs — des guetteurs de pierre qui éclairaient le chemin — se sont endormis.',
        'Ysé prend la vieille planche de sa grand-mère et une clochette de laiton qui ne sonne qu\u2019auprès de la lumière. Elle part vers l\u2019horizon.',
    ],
    ending: 'Il y aura d\u2019autres horizons.',
    epilogue: "La caravane traverse, au lever du jour, le même sable qu'autrefois.",
});

export const CHAPTERS = deepFreeze([
    {
        id: 'ch1',
        numeral: 'I',
        title: 'Le départ',
        levelId: LEVEL_IDS.dunes,
        time: 'aube',
        acts: 5,
        introduces: ['saut', 'salto', 'passage haut', 'chant de pierre'],
        arrival: 'Le premier feu répond.',
        firstXp: 250,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'departure' },
            { id: 'B1', act: 2, local: 120, kind: 'firstBell' },
            { id: 'B2', act: 4, local: 200, kind: 'arrival' },
        ],
    },
    {
        id: 'ch2',
        numeral: 'II',
        title: 'Le vent',
        levelId: LEVEL_IDS.canyon,
        time: 'jour',
        acts: 6,
        introduces: ['souffles', 'plané'],
        feature: 'glide',
        arrival: 'Le vent se souvient de la route.',
        firstXp: 250,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 3, local: 60, kind: 'gusts' },
            { id: 'B2', act: 5, local: 200, kind: 'arrival' },
        ],
    },
    {
        id: 'ch3',
        numeral: 'III',
        title: 'Les sources',
        levelId: LEVEL_IDS.oasis,
        time: 'crépuscule',
        acts: 6,
        introduces: ['saisie', 'variété'],
        feature: 'grab',
        arrival: "L'eau garde les reflets.",
        firstXp: 250,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 3, local: 60, kind: 'fireflies' },
            { id: 'B2', act: 5, local: 200, kind: 'arrival' },
        ],
    },
    {
        id: 'ch4',
        numeral: 'IV',
        title: 'La veille',
        levelId: LEVEL_IDS.ruins,
        time: 'nuit',
        acts: 8,
        introduces: ['cadence', 'aqueduc'],
        feature: 'grind',
        arrival: 'La nuit laisse passer.',
        firstXp: 250,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 4, local: 60, kind: 'lanterns' },
            { id: 'B2', act: 7, local: 200, kind: 'arrival' },
        ],
    },
    {
        id: 'ch5',
        numeral: 'V',
        title: 'Le retour',
        levelId: LEVEL_IDS.finale,
        time: 'aube retrouvée',
        acts: 4,
        introduces: ['tout, en douceur'],
        arrival: null,
        firstXp: 400,
        memories: 3,
        ending: true,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 2, local: 60, kind: 'windRises' },
            { id: 'B2', act: 3, local: 200, kind: 'arrival' },
        ],
    },
]);

export const MEMORY_TOTAL = CHAPTERS.reduce((sum, chapter) => sum + chapter.memories, 0);

export function chapterById(id: string) {
    return CHAPTERS.find((chapter) => chapter.id === id) ?? null;
}

export const MASTERY_ALL = 7;
