// @ts-check
// Deterministic visual acts: each five-act phrase visits every mood once.
// Pure functions keep distant chunks identical regardless of loading order.
/** @typedef {'desert' | 'canyon' | 'oasis' | 'ruins'} BiomeKind */
/** @typedef {{ x0: number, x1: number }} DeckGap */
/** @typedef {{ act: number, start: number, end: number, ramp: number, arch: number, skew: number, gaps: readonly DeckGap[] }} Fork */
/** @typedef {{ id: number, x0: number, x1: number, lipY0: number, lipY1: number, depth: number }} Chasm */
/** @typedef {{ id: number, kind: 'rock' | 'pillar', x: number, x0: number, x1: number, height: number, top: number, width: number, ground: number }} Obstacle */
/** @typedef {{ id: number, kind: string, x: number, y: number, route: string, points: number }} Relic */
/** @typedef {{ type: string, x0: number, x1: number, [key: string]: unknown }} TerrainPhrase */
/**
 * @typedef {object} Layout
 * @property {number} act
 * @property {number} start
 * @property {boolean} procedural
 * @property {number} difficulty
 * @property {number} tier
 * @property {Fork | null} fork
 * @property {readonly Chasm[]} gaps
 * @property {readonly Obstacle[]} rocks
 * @property {readonly Relic[] | null} relics
 * @property {readonly TerrainPhrase[]} phrases
 */
/**
 * A Level, a seeded level (`plan`) or a Sequence (`segmentAt`).
 * @typedef {object} LayoutSource
 * @property {string} [id]
 * @property {unknown} [segmentAt]
 * @property {(act: number) => { level: LayoutSource, startAct: number, start: number }} [segmentOfAct]
 * @property {{ actPlan: (act: number) => Layout }} [plan]
 */
/**
 * @typedef {object} TravelProfile
 * @property {number} floor
 * @property {number} cap
 * @property {number} slopeGravity
 * @property {number} friction
 * @property {number} airDrag
 * @property {number} pumpDown
 * @property {number} pumpUp
 * @property {number} capEase
 * @property {number} landGain
 * @property {number} landGainMax
 * @property {number} landLoss
 * @property {number} landLossMax
 */

export const ACT_LENGTH = 240;
export const SKYWAY_START = 62;
export const SKYWAY_END = 174;
export const SKYWAY_RAMP = 24;

// Authored level id -> biome kind. Exact ids only: an unknown id keeps the
// historical 'desert' fallback instead of guessing from fragments of its name.
/** @type {Readonly<Record<string, BiomeKind>>} */
const BIOME_KINDS = Object.freeze({
    'aube-des-dunes': 'desert',
    'les-falaises-roses': 'canyon',
    'jardins-du-ciel': 'oasis',
    'arches-de-lune': 'ruins',
    // Voyage finale (story-exclusive): a dunes-rhythm desert under its own dawn palette.
    'aube-retrouvee': 'desert'
});
// Per-biome seeds and relief; the first three values predate 'ruins' and must not change.
/** @type {Readonly<Record<BiomeKind, number>>} */
const BIOME_SALTS = Object.freeze({ desert: 43, canyon: 71, oasis: 109, ruins: 157 });
/** @type {Readonly<Record<BiomeKind, number>>} */
const RELIEF_AMPLITUDES = Object.freeze({ desert: 1, canyon: 1.25, oasis: .8, ruins: .7 });

/**
 * @param {string | null | undefined} levelId
 * @returns {BiomeKind}
 */
export function biomeKind(levelId) {
    return typeof levelId === 'string' && Object.hasOwn(BIOME_KINDS, levelId) ? BIOME_KINDS[levelId] : 'desert';
}

// Small, seeded rhythmic variations; the first act teaches an unchanging line.
/**
 * @param {string | null | undefined} levelId
 * @param {number} actIndex
 * @param {number} slot
 */
export function rewardOffset(levelId, actIndex, slot) {
    if (actIndex === 0 || ![108, 124, 140].includes(slot)) return 0;
    return [-2, 0, 1][Math.floor(hash(actIndex * 7 + slot, BIOME_SALTS[biomeKind(levelId)]) * 3)];
}

/**
 * @param {number} index
 * @param {number} [salt]
 */
export function hash(index, salt = 0) {
    let value = (Math.imul(index | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b)) >>> 0;
    value = Math.imul(value ^ value >>> 16, 0x7feb352d);
    value = Math.imul(value ^ value >>> 15, 0x846ca68b);
    return ((value ^ value >>> 16) >>> 0) / 4294967296;
}

/** @type {Record<BiomeKind, string[]>} */
const moods = {
    desert: ['Dunes de verre', 'Vestiges ensablés', 'Caravane des vents', 'Mer dorée', 'Sanctuaires oubliés'],
    canyon: ['Portes de pierre', 'Gorges écarlates', 'Forêt de flèches', 'Ponts anciens', 'Hauts plateaux'],
    oasis: ['Jardins suspendus', 'Rives des lucioles', 'Bosquets bleus', 'Temple des sources', 'Palmeraie nocturne'],
    ruins: ['Colonnade du silence', "Terrasses d'argent", 'Aqueduc endormi', 'Cour des lanternes', 'Veille des étoiles']
};

// Direct-mapped, fixed-size phrase cache per biome. A miss always reconstructs
// from phrase indices, never from cache history; distant chunks stay identical
// regardless of loading order. Each entry holds all five corrected slots.
const PHRASE_CACHE_SIZE = 32;
/** @type {Record<string, ({ phrase: number, order: number[] } | undefined)[]>} */
const phraseCache = Object.fromEntries(Object.keys(moods).map(kind => [kind, Array(PHRASE_CACHE_SIZE)]));

/**
 * @param {number} index
 * @param {BiomeKind} kind
 */
function actVariant(index, kind) {
    const phrase = Math.floor(index / 5);
    const slot = index % 5;
    const cache = phraseCache[kind];
    const cacheSlot = phrase % PHRASE_CACHE_SIZE;
    const cached = cache[cacheSlot];
    if (cached?.phrase === phrase) return cached.order[slot];

    const salt = BIOME_SALTS[kind];
    const order = phraseOrder(phrase, salt);
    if (phrase > 0) {
        // Swapping only slots 0 and 1 never changes the preceding phrase's last slot.
        const previous = phraseOrder(phrase - 1, salt)[4];
        if (order[0] === previous) [order[0], order[1]] = [order[1], order[0]];
    }
    cache[cacheSlot] = { phrase, order };
    return order[slot];
}

/**
 * @param {number} phrase
 * @param {number} salt
 */
function phraseOrder(phrase, salt) {
    const order = [0, 1, 2, 3, 4];
    for (let position = 4; position > 0; position--) {
        const swap = Math.floor(hash(phrase * 5 + position, salt) * (position + 1));
        [order[position], order[swap]] = [order[swap], order[position]];
    }
    return order;
}

/**
 * @param {string | null | undefined} levelId
 * @param {number} x
 */
export function worldAct(levelId, x) {
    const index = Math.max(0, Math.floor(x / ACT_LENGTH));
    const kind = biomeKind(levelId);
    const variant = actVariant(index, kind);
    return { index, kind, variant, name: moods[kind][variant], start: index * ACT_LENGTH };
}

// Zero at each act boundary, so the terrain and rider collision stay seamless.
/**
 * @param {string | null | undefined} levelId
 * @param {number} x
 */
export function journeyRelief(levelId, x) {
    if (x <= 0) return 0;
    const act = worldAct(levelId, x);
    const t = (x - act.start) / ACT_LENGTH;
    const envelope = Math.sin(Math.PI * t) ** 2;
    const seed = hash(act.index, 18) * Math.PI * 2;
    const amplitude = RELIEF_AMPLITUDES[act.kind];
    return envelope * amplitude * (Math.sin(t * Math.PI * 6 + seed) * .63
        + Math.sin(t * Math.PI * 12 - seed) * .24);
}

// FNV-1a of a string: fixed seeds (Voyage chapters) from their ids.
/** @param {unknown} text */
export function seedFromString(text) {
    let value = 2166136261;
    const source = String(text ?? '');
    for (let index = 0; index < source.length; index++) value = Math.imul(value ^ source.charCodeAt(index), 16777619);
    return value >>> 0;
}

// --- Horizons 3.0 « Flow » V2 (WorldGenerationAgent): per-act layout --------
// Every act has one frozen layout in world coordinates (cached, order-free):
//   { act, start, procedural, difficulty, tier, fork, gaps, rocks, relics, phrases }
//   fork   { act, start, end, ramp, arch, skew, gaps: [{ x0, x1 }] } or null (no fork)
//   gaps   chasms { id, x0, x1, lipY0, lipY1, depth } — the void is (x0, x1)
//   rocks  obstacles { id, kind: 'rock' | 'pillar', x, x0, x1, height, top }
//   relics { id, kind, x, y, route, points } or null (authored lap pickups)
//   phrases the terrain segments { type, x0, x1, ... } (Terrain.js library)
// Plain authored levels: the historical fork at act-local 62–174 (bit-identical
// deck), nothing else. Seeded levels (Terrain.seededLevel) carry `plan`, whose
// actPlan(localAct) is the generated layout. A Sequence resolves the act's
// segment and shifts that level's layout by the segment start.
/** @type {readonly never[]} */
const EMPTY_LIST = Object.freeze([]);
const LAYOUT_CACHE = 64;
/** @type {WeakMap<LayoutSource, (Layout | undefined)[]>} */
const layoutCaches = new WeakMap();
export const DIFFICULTY_TIERS = Object.freeze(['calme', 'éveil', 'élan', 'vertige', 'expert']);

/**
 * @param {LayoutSource | null | undefined} source
 * @param {number} act
 * @returns {Layout | null}
 */
export function actLayout(source, act) {
    if (!source || !(act >= 0)) return null;
    const index = Math.floor(act);
    let cache = layoutCaches.get(source);
    if (cache === undefined) {
        cache = new Array(LAYOUT_CACHE);
        layoutCaches.set(source, cache);
    }
    const slot = index & (LAYOUT_CACHE - 1);
    const hit = cache[slot];
    if (hit !== undefined && hit.act === index) return hit;
    const layout = buildLayout(source, index);
    cache[slot] = layout;
    return layout;
}

/**
 * @param {LayoutSource} source
 * @param {number} act
 * @returns {Layout}
 */
function buildLayout(source, act) {
    if (source.segmentAt && source.segmentOfAct) {
        const segment = source.segmentOfAct(act);
        return shiftLayout(/** @type {Layout} */ (actLayout(segment.level, act - segment.startAct)), segment.start, act);
    }
    if (source.plan) return source.plan.actPlan(act);
    return legacyLayout(source, act);
}

// Also Terrain.js's act 0 of a seeded level (the authored intro keeps its fork).
/**
 * @param {LayoutSource | null | undefined} level
 * @param {number} act
 * @param {number} [difficulty]
 * @returns {Layout}
 */
export function legacyLayout(level, act, difficulty = 0) {
    const start = act * ACT_LENGTH;
    return Object.freeze({ act, start, procedural: false, difficulty, tier: 0,
        fork: Object.freeze({ act, start: start + SKYWAY_START, end: start + SKYWAY_END, ramp: SKYWAY_RAMP,
            arch: biomeKind(level?.id) === 'canyon' ? 5 : 4, skew: 1, gaps: EMPTY_LIST }),
        gaps: EMPTY_LIST, rocks: EMPTY_LIST, relics: null, phrases: EMPTY_LIST });
}

// Deep copy with world positions shifted (a Voyage segment); ids and act indices
// follow the global act. Allocates once per act (cached by actLayout).
const POSITION_KEYS = new Set(['x', 'x0', 'x1', 'start', 'end', 'lip', 'crest', 'edge', 'land', 'release']);
const ID_STRIDE = 16;
/**
 * @param {Layout} layout
 * @param {number} offset
 * @param {number} act
 * @returns {Layout}
 */
function shiftLayout(layout, offset, act) {
    if (offset === 0 && layout.act === act) return layout;
    const dAct = act - layout.act;
    /** @type {(value: unknown) => unknown} */
    const shift = value => {
        if (Array.isArray(value)) return value.length ? Object.freeze(value.map(shift)) : EMPTY_LIST;
        if (!value || typeof value !== 'object') return value;
        /** @type {Record<string, unknown>} */
        const out = {};
        const record = /** @type {Record<string, unknown>} */ (value);
        for (const key of Object.keys(record)) {
            const item = record[key];
            if (typeof item === 'number') {
                out[key] = POSITION_KEYS.has(key) ? item + offset : key === 'id' ? item + dAct * ID_STRIDE
                    : key === 'act' ? item + dAct : item;
            } else out[key] = shift(item);
        }
        return Object.freeze(out);
    };
    return /** @type {Layout} */ (shift(layout));
}

/**
 * @param {LayoutSource | null | undefined} source
 * @param {number} act
 * @returns {Fork | null}
 */
export function forkOfAct(source, act) {
    return actLayout(source, act)?.fork ?? null;
}

// The fork of the act holding x (null: none, or x < 0).
/**
 * @param {LayoutSource | null | undefined} source
 * @param {number} x
 * @returns {Fork | null}
 */
export function forkAt(source, x) {
    return x >= 0 ? forkOfAct(source, Math.floor(x / ACT_LENGTH)) : null;
}

// Chasm whose void (x0, x1) holds x, or null. Pure, allocation-free.
/**
 * @param {LayoutSource | null | undefined} source
 * @param {number} x
 * @returns {Chasm | null}
 */
export function gapAt(source, x) {
    if (!(x >= 0)) return null;
    const gaps = actLayout(source, Math.floor(x / ACT_LENGTH))?.gaps ?? EMPTY_LIST;
    for (let i = 0; i < gaps.length; i++) if (x > gaps[i].x0 && x < gaps[i].x1) return gaps[i];
    return null;
}

// The hazard spanning x on the lower line: a chasm or an obstacle, else null.
// (For later waves: storm pacing, HUD chevrons.)
/**
 * @param {LayoutSource | null | undefined} source
 * @param {number} x
 * @returns {Chasm | Obstacle | null}
 */
export function hazardAt(source, x) {
    const gap = gapAt(source, x);
    if (gap || !(x >= 0)) return gap;
    const rocks = actLayout(source, Math.floor(x / ACT_LENGTH))?.rocks ?? EMPTY_LIST;
    for (let i = 0; i < rocks.length; i++) if (x >= rocks[i].x0 && x <= rocks[i].x1) return rocks[i];
    return null;
}

// Terrain phrase (segment of the Terrain.js library) holding x, or null
// (authored acts). Named `phraseAt` because Sequence.segmentAt is the biome segment.
/**
 * @param {LayoutSource | null | undefined} source
 * @param {number} x
 * @returns {TerrainPhrase | null}
 */
export function phraseAt(source, x) {
    if (!(x >= 0)) return null;
    const phrases = actLayout(source, Math.floor(x / ACT_LENGTH))?.phrases ?? EMPTY_LIST;
    for (let i = 0; i < phrases.length; i++) if (x >= phrases[i].x0 && x < phrases[i].x1) return phrases[i];
    return null;
}

// Difficulty 0..1 of the act holding x and its tier (0 calme … 4 expert).
/**
 * @param {LayoutSource | null | undefined} source
 * @param {number} x
 */
export function difficultyAt(source, x) {
    return actLayout(source, Math.max(0, Math.floor(x / ACT_LENGTH)))?.difficulty ?? 0;
}
/**
 * @param {LayoutSource | null | undefined} source
 * @param {number} x
 */
export function difficultyTier(source, x) {
    return actLayout(source, Math.max(0, Math.floor(x / ACT_LENGTH)))?.tier ?? 0;
}

/**
 * @param {Fork} fork
 * @param {number} x
 */
function inDeckGap(fork, x) {
    const gaps = fork.gaps;
    for (let i = 0; i < gaps.length; i++) if (x > gaps[i].x0 && x < gaps[i].x1) return true;
    return false;
}

// Deck over [fork.start, fork.end): ramps, arch (skew < 1 moves the crest early,
// so the longer second half runs downhill = the fast line) and undulation.
// For the historical fork (62–174, skew 1) this is the pre-V2 formula bit for bit.
/**
 * @param {Fork} fork
 * @param {number} x
 * @param {number} groundHeight
 */
function deckHeight(fork, x, groundHeight) {
    const local = x - fork.start;
    const t = local / (fork.end - fork.start);
    const arch = Math.sin(Math.PI * (fork.skew === 1 ? t : t ** fork.skew)) ** 2;
    const undulation = Math.sin(t * Math.PI * 6) * arch * .32;
    const rampIn = Math.min(1, local / fork.ramp);
    const rampOut = Math.min(1, (fork.end - x) / fork.ramp);
    const rise = Math.max(0, Math.min(rampIn, rampOut));
    const easing = rise * rise * (3 - 2 * rise);
    return groundHeight + easing * (2.8 + arch * fork.arch + undulation);
}

// A second traversable route appears in (most) acts. Its height is evaluated from
// the same world coordinates as the terrain, so streaming never changes physics.
// `level` may be a Sequence: the act's own level (and segment offset) sets the fork.
// Flow V2: null inside a deck gap (the upper line's risk).
/**
 * @param {LayoutSource | null | undefined} level
 * @param {number} x
 * @param {number} groundHeight
 * @returns {number | null}
 */
export function skywayHeight(level, x, groundHeight) {
    const fork = forkAt(level, x);
    if (fork === null || x < fork.start || x >= fork.end || inDeckGap(fork, x)) return null;
    return deckHeight(fork, x, groundHeight);
}

// The deck as if unbroken (gaps ignored): rendering over a gap, landing sweeps.
/**
 * @param {LayoutSource | null | undefined} level
 * @param {number} x
 * @param {number} groundHeight
 * @returns {number | null}
 */
export function skywayProfileHeight(level, x, groundHeight) {
    const fork = forkAt(level, x);
    if (fork === null || x < fork.start || x >= fork.end) return null;
    return deckHeight(fork, x, groundHeight);
}

// --- Horizons 3.0 « Flow » momentum (wave V1, PhysicsAgent) -----------------
// One button, Tiny Wings / Alto feel. Grounded, holding = « plonger / pomper »:
// pressing into a descent adds a strong acceleration, holding on a climb costs a
// little (skilled play: hold in the dips, release at the crest). Holding never
// brakes any more. A passive rider slowly bleeds speed; the floor is low enough
// that a bad rhythm genuinely feels slow, the cap high enough to feel earned.
// Speed is world units per second; slope is rise per horizontal unit.
// Profiles are frozen constants (no per-step allocation). Zen keeps today's
// gentleness: floor 7.2, friction 0.22, no climb cost, no landing loss.
// V6 (GameplayAgent, ISS-042): release = jump, so the intended rhythm (hold
// down the dip *and up the next face*, release at the crest) always holds on
// the climb. The V1 climb cost (pumpUp 5) was therefore a tax on exactly that
// technique: a rider pumping symmetric hills gained 9·|s| on the way down and
// paid 5·s on the (slower, longer) way up, so the pump roughly broke even and
// average players sat at the 5 u/s floor for the first minute. The climb cost
// is now token (« en perd un peu »), the dive a bit stronger and the up-face
// landing loss softer; the skill ceiling stays in crest timing (perfect
// launch), down-face landings, tricks and Flow.
export const SPEED_FLOOR = 5;
export const SPEED_CAP = 40;
/** @type {Readonly<TravelProfile>} */
export const FLOW = Object.freeze({
    floor: SPEED_FLOOR, cap: SPEED_CAP,
    slopeGravity: 11,    // u/s² per unit of slope, both ways (unchanged)
    friction: 0.3,       // u/s² grounded rolling loss (was 0.22)
    airDrag: 0.055,      // u/s² airborne (unchanged)
    pumpDown: 11,        // extra u/s² per unit of downslope while holding (V1: 9)
    pumpUp: 1,           // extra loss per unit of upslope while holding (V1: 5)
    capEase: 6,          // u/s² decay toward the cap when above it (a bonus ended)
    landGain: 0.5, landGainMax: 6,   // landing onto a down-face converts the fall
    landLoss: 0.2, landLossMax: 2    // landing into an up-face costs speed (V1: 0.45 / 5)
});
// Voyage: the same controls and losses, but the historical 7.2 floor, so every
// reachability guarantee (memories, rails, thermals: proven from 7.2 m/s up)
// holds even for a rider with a poor rhythm.
/** @type {Readonly<TravelProfile>} */
export const VOYAGE_FLOW = Object.freeze({ ...FLOW, floor: 7.2 });
/** @type {Readonly<TravelProfile>} */
export const ZEN_FLOW = Object.freeze({
    floor: 7.2, cap: 32, slopeGravity: 11, friction: 0.22, airDrag: 0.055,
    pumpDown: 7, pumpUp: 0, capEase: 6,
    landGain: 0.5, landGainMax: 5, landLoss: 0, landLossMax: 0
});

// 'libre' (and any unknown mode) → FLOW, 'voyage' → VOYAGE_FLOW, 'zen' → ZEN_FLOW.
/** @param {string} mode */
export function travelProfile(mode) {
    return mode === 'zen' ? ZEN_FLOW : mode === 'voyage' ? VOYAGE_FLOW : FLOW;
}

// The live cap. `bonus` is the later « Flow mode » hook (state.speedCapBonus).
/**
 * @param {Readonly<TravelProfile>} [profile]
 * @param {number} [bonus]
 */
export function speedCap(profile = FLOW, bonus = 0) {
    return profile.cap + (bonus > 0 ? bonus : 0);
}

// Above the cap (a cap bonus just ended) speed eases down instead of snapping.
/**
 * @param {number} speed
 * @param {number} next
 * @param {number} cap
 * @param {number} ease
 * @param {number} dt
 */
function capSpeed(speed, next, cap, ease, dt) {
    return next <= cap ? next : Math.max(cap, Math.min(next, speed - ease * dt));
}

/**
 * @param {number} speed
 * @param {number} slope
 * @param {boolean} grounded
 * @param {number} dt
 * @param {boolean} [pumping]
 * @param {Readonly<TravelProfile>} [profile]
 * @param {number} [capBonus]
 */
export function nextTravelSpeed(speed, slope, grounded, dt, pumping = false, profile = FLOW, capBonus = 0) {
    let acceleration;
    if (grounded) {
        acceleration = -slope * profile.slopeGravity - profile.friction;
        if (pumping) acceleration += slope < 0 ? -slope * profile.pumpDown : -slope * profile.pumpUp;
    } else {
        acceleration = -profile.airDrag;
    }
    const next = capSpeed(speed, speed + acceleration * dt, speedCap(profile, capBonus), profile.capEase, dt);
    return Math.max(profile.floor, next);
}

// Touchdown speed change: the fall (vy < 0) is converted along the slope under
// the board. A down-face (vy · slope > 0) gives speed like Tiny Wings, flat
// ground changes nothing, an up-face costs speed. Bounded both ways; never
// pushes under the floor or over the cap (a speed already outside is kept).
/**
 * @param {number} speed
 * @param {number} vy
 * @param {number} slope
 * @param {Readonly<TravelProfile>} [profile]
 * @param {number} [capBonus]
 */
export function landingSpeed(speed, vy, slope, profile = FLOW, capBonus = 0) {
    // A rising contact (ground climbing faster than the rider) converts nothing.
    if (!(vy < 0)) return speed;
    const conversion = vy * slope;
    if (conversion > 0) {
        const gain = Math.min(profile.landGainMax, conversion * profile.landGain);
        return Math.max(speed, Math.min(speedCap(profile, capBonus), speed + gain));
    }
    const loss = Math.min(profile.landLossMax, -conversion * profile.landLoss);
    return loss > 0 ? Math.max(Math.min(speed, profile.floor), speed - loss) : speed;
}

// Airborne gravity. Up to FLOAT_SPEED it is the historical 20 u/s² (every
// reachability guarantee measured at 7.2–20 m/s — Story memories, rails,
// relics — is untouched). Faster riders float: gravity eases to FLOAT_GRAVITY
// at the cap, so a pumped launch hangs long enough for doubles and triples
// without leaving the frame as high as a 20 u/s² arc would.
export const GRAVITY = 20;
export const FLOAT_SPEED = 20;
export const FLOAT_GRAVITY = 10;

/** @param {number} speed */
export function airGravity(speed) {
    if (!(speed > FLOAT_SPEED)) return GRAVITY;
    const t = Math.min(1, (speed - FLOAT_SPEED) / (SPEED_CAP - FLOAT_SPEED));
    return GRAVITY + (FLOAT_GRAVITY - GRAVITY) * t;
}

// A jump always leaves the slope under the board: the launch keeps the charged
// impulse, but on a climb (now or a short look-ahead further on) it is raised
// to the ground's own climb rate plus JUMP_MIN_LIFT. Gentle slopes are
// unchanged; a steep terrace can no longer outrun a tap jump and swallow it.
export const JUMP_MIN_LIFT = 6;
export const JUMP_LOOKAHEAD = .1;
// Flow V1: above FLOAT_SPEED a second look-ahead sample (0.2 s) also counts, so
// a 40 u/s jump at the foot of a steep climb still reads as a hop. At 7.2–20 m/s
// launches are unchanged (Story.js places crest memories with one sample).
export const JUMP_LOOKAHEAD_FAST = .2;

// Climb ahead of a launch: slope at +JUMP_LOOKAHEAD s and, when fast, at
// +JUMP_LOOKAHEAD_FAST s. `slopeAt(x)` reads the launch route.
/**
 * @param {(x: number) => number} slopeAt
 * @param {number} x
 * @param {number} travel
 */
export function launchAheadSlope(slopeAt, x, travel) {
    const near = slopeAt(x + travel * JUMP_LOOKAHEAD);
    return travel > FLOAT_SPEED ? Math.max(near, slopeAt(x + travel * JUMP_LOOKAHEAD_FAST)) : near;
}

// Flow launch (V1): the up-face just ridden is carried into the jump along its
// tangent (big speed on a kicker = big air), and a release inside the crest
// window is « parfait ». faceSlope = steepest climb over the last FACE_LOOKBACK
// seconds (so a release on the crest itself still carries its face).
export const LAUNCH_CARRY = 0.6;     // share of the face climb rate (slope × speed) carried
export const LAUNCH_VY_MAX = 18;     // carried lift never pushes a launch above this
export const FACE_LOOKBACK = .12;    // s behind the rider read as the up-face
export const CREST_EARLY = .1;       // s: a crest this close ahead is inside the window ...
export const CREST_LATE = .06;       // ... or this far behind
export const CREST_FACE_MIN = .06;   // a real climb leads to the crest
export const CREST_TURN = -.02;      // ... and the ground turns down after it
export const PERFECT_LIFT = 2.5;     // u/s of vy for a perfect release
export const PERFECT_SPEED = 1.5;    // u/s of travel speed for a perfect release

// behindSlope: slope CREST_LATE s behind; aheadSlope: slope CREST_EARLY s ahead.
/**
 * @param {number} behindSlope
 * @param {number} aheadSlope
 */
export function isCrestRelease(behindSlope, aheadSlope) {
    return behindSlope >= CREST_FACE_MIN && aheadSlope <= CREST_TURN;
}

// The charge adds a little travel speed, up to the live cap (a speed already
// above it, during a cap bonus, is kept).
/**
 * @param {number} speed
 * @param {number} charge
 * @param {number} [cap]
 */
export function launchSpeed(speed, charge, cap = SPEED_CAP) {
    return Math.max(speed, Math.min(cap, speed + charge * 1.1));
}

// Four-argument calls are the historical launch (bit for bit below the old
// 28 cap; Story.js and the reachability tests use them for 7.2–20 m/s
// placements). The flow terms only add lift, bounded by LAUNCH_VY_MAX.
/**
 * @param {number} speed
 * @param {number} slope
 * @param {number} charge
 * @param {number} [aheadSlope]
 * @param {number} [faceSlope]
 * @param {boolean} [perfect]
 */
export function launchVelocity(speed, slope, charge, aheadSlope = slope, faceSlope = 0, perfect = false) {
    const impulse = 9 + charge * 5.8 + Math.max(0, -slope) * 1.4 + Math.min(2, speed * .07);
    const launch = launchSpeed(speed, charge);
    const climb = Math.max(0, slope, aheadSlope) * launch;
    const base = Math.max(impulse, climb + JUMP_MIN_LIFT);
    const bonus = LAUNCH_CARRY * Math.max(0, faceSlope) * launch + (perfect ? PERFECT_LIFT : 0);
    if (!(bonus > 0)) return base;
    return Math.max(base, Math.min(base + bonus, LAUNCH_VY_MAX));
}

// Contact is resolved by position, whatever the vertical velocity: ground (or a
// deck) rising faster than the rider is a landing, never a pass-through. The
// velocity argument is kept for call compatibility only.
/**
 * @param {LayoutSource | null | undefined} level
 * @param {number} x
 * @param {number} previousY
 * @param {number} currentY
 * @param {number} velocity
 * @param {number} groundHeight
 * @param {{ previousX?: number, previousGroundHeight?: number, skipSkywayRamp?: boolean }} [options]
 * @returns {'skyway' | 'ground' | null}
 */
export function landingRoute(level, x, previousY, currentY, velocity, groundHeight,
    { previousX = x, previousGroundHeight = groundHeight, skipSkywayRamp = false } = {}) {
    const upper = skywayHeight(level, x, groundHeight);
    // Compare both ends of the fixed step against the same rendered surface.
    // The deck is one-way (it only catches a rider who was above it). The
    // rising entry ramp can catch an airborne rider; an intentional jump
    // over the fork can opt out of that ramp without disabling later landings.
    // Flow V2: the previous end reads the unbroken deck, so a rider arriving
    // from over a deck gap still lands on its far edge (no one-step tunnel).
    if (upper !== null) {
        const previousUpper = skywayProfileHeight(level, previousX, previousGroundHeight);
        const fork = forkAt(level, x);
        if (fork !== null && previousUpper !== null && (!skipSkywayRamp || x >= fork.start + fork.ramp)
            && previousY >= previousUpper + .45 && currentY <= upper + .45) return 'skyway';
    }
    if (currentY <= groundHeight + .45) return 'ground';
    return null;
}

// The ramp carries riders who commit to the upper path. Only an actual jump
// before the split (Simulation: state.skipSkywayRamp) vaults over its entrance
// to keep the lower path. Since Horizons 3.0 holding means diving, so a rider
// who holds (pumps) onto the ramp takes the skyway like one who rolls in.
// Flow V2: the entrance is the first 4 u of the act's own fork (if any).
/**
 * @param {LayoutSource | null | undefined} level
 * @param {number} x
 * @param {number} riderY
 * @param {number} groundHeight
 * @param {boolean} [jumping]
 */
export function skywayEntrance(level, x, riderY, groundHeight, jumping = false) {
    if (jumping || !(x >= 0)) return false;
    const fork = forkAt(level, x);
    if (fork === null || x < fork.start || x >= fork.start + 4) return false;
    const upper = skywayHeight(level, x, groundHeight);
    return upper !== null && Math.abs(riderY - (upper + .45)) < .35;
}

/**
 * @param {LayoutSource | null | undefined} level
 * @param {number} x
 * @param {number} groundHeight
 * @param {number} riderY
 * @param {boolean} jumped
 * @param {string} [route]
 */
export function routeDecision(level, x, groundHeight, riderY, jumped, route = 'ground') {
    if (route !== 'ground') return route;
    return skywayEntrance(level, x, riderY, groundHeight, jumped) ? 'skyway' : 'ground';
}
