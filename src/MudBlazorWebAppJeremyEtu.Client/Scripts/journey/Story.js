// @ts-check
// Horizons 2.0 Voyage story layout (pure, deterministic, R2b; LevelDesign).
// No DOM, audio or Three.js. Given the chapter sequence (meta/Catalog.js
// CHAPTERS mapped onto the Sequence segments) and a world adapter, it returns
// frozen world-x positions for the chapter beats, the chapter ends and three
// optional « souvenirs » per chapter placed on risky lines:
//   skyway  — above the upper deck, one hop above its rest height (route-aware)
//   cadence — past a rail end, on the arc of a hop taken in the last-joint window
//   thermal — near the exit of a thermal column, on the rising line of an open wing
//   crest   — high over the ground after the passage: a charged jump
// Every placement is derived from the same pure world queries Simulation uses,
// so it is reachable by construction (tests/journey-story.test.mjs replays the
// canonical lines). Act 0 of each chapter (seam/transition, teaching) stays free.
//
// world adapter: { ground(x) -> height, deck(x) -> skyway surface | null,
//                  features(globalAct) -> { rails, thermals } (Features.actFeatures),
//                  fork?(globalAct) -> WorldSequence.forkOfAct (Flow V2: forks move
//                  per act; without it the historical act-local 62–174 is assumed) }
import { ACT_LENGTH, SKYWAY_END, launchVelocity, launchSpeed, JUMP_LOOKAHEAD } from './WorldSequence.js';
import { GRAVITY, RIDER_FOOT, railY, railHopVelocity, railExitVelocity, cadenceWindow, thermalAt, thermalLift,
    wingVertical, wingSpeed } from './Features.js';

/**
 * @typedef {(x: number) => number} GroundFn
 * @typedef {'skyway' | 'cadence' | 'thermal' | 'crest'} MemoryKind
 * @typedef {import('./Features.js').Rail} StoryRail
 * @typedef {import('./Features.js').Thermal} StoryThermal
 * @typedef {{ end: number }} StoryFork
 * @typedef {{ ground: GroundFn, deck: (x: number) => number | null | undefined,
 *   features: (act: number) => { rails?: readonly StoryRail[], thermals?: readonly StoryThermal[] } | null | undefined,
 *   fork?: (act: number) => StoryFork | null | undefined }} StoryWorld
 * @typedef {{ id: string, kind: string, act: number, local: number }} ChapterBeat
 * @typedef {{ id: string, levelId: string, acts: number, memories?: number, beats?: ChapterBeat[] }} StoryChapterSpec
 * @typedef {{ kind: MemoryKind, route: string | null, x: number, y: number, railId?: number, thermalId?: number }} Memory
 * @typedef {Memory & { id: string, chapterId: string, index: number, slot: number, act: number, local: number }} PlacedMemory
 * @typedef {{ chapterId: string, beat: string, kind: string, x: number }} BeatPosition
 * @typedef {{ chapter: StoryChapterSpec, start: number, end: number, acts: number, catalogIndex: number }} VoyageEntry
 * @typedef {{ id: string, catalogIndex: number, start: number, end: number, acts: number,
 *   memories: PlacedMemory[], beats: BeatPosition[] }} StoryChapter
 * @typedef {{ chapters: StoryChapter[], beats: BeatPosition[], memories: PlacedMemory[], slots: number, length: number }} Story
 */

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const key of Object.keys(value)) deepFreeze(/** @type {Record<string, unknown>} */ (value)[key]);
    }
    return value;
}

// Collection window around a memory (rider origin = surface + RIDER_FOOT).
// Slightly wider than a shard (0.7 × 1.25): a memory is a destination, not a test of pixels.
export const MEMORY_REACH_X = 0.9;
export const MEMORY_REACH_Y = 1.3;
export const MEMORIES_PER_CHAPTER = 3;
export const SKYWAY_MEMORY_LOCAL = 152;   // after the deck's high shards, before the ramp down
export const SKYWAY_MEMORY_LIFT = 2.3;    // above the deck rest: riding misses, any hop takes it
export const CREST_MEMORY_LOCAL = 182;    // after the passage, before zone B demands
export const CREST_MEMORY_LIFT = 4.4;     // flat-ground equivalent (tap apex 3.03 + window 1.3 + margin)
export const CREST_TAP_MARGIN = 0.12;     // u between the memory window and the highest tap-jump arc
const CREST_RUN_UP = 34;                  // u of take-offs checked (a 28 m/s tap jump reaches 31 u)
// Tap speeds checked: the climb rule applies up to 20 m/s (the design range);
// 24–28 m/s count their impulse only (nobody holds 28 m/s up a terrace), which
// keeps the old flat-ground guarantee (a 28 m/s tap apex is 3.03 u).
const CREST_SPEEDS = Object.freeze([7.2, 8.5, 10, 11.5, 13, 15, 17, 18.5, 20, 24, 28]);
const CREST_CLIMB_SPEED = 20;
export const CADENCE_MEMORY_AFTER = 3;    // u past the rail end
export const THERMAL_MEMORY_MIN_LIFT = 4;   // above the ground rest
export const CANONICAL_SPEED = 11;        // m/s of the reference lines
const SIM_STEP = 1 / 120;
const MIN_LOCAL = 12, MAX_LOCAL = 228;    // keep clear of act seams
const LAST_ACT_MAX_LOCAL = 188;           // ... and of the chapter transition / arrival

// Per chapter: [kind, chapter-local act] × 3, echoing what the chapter introduces.
/** @type {Record<string, [MemoryKind, number][]>} */
export const MEMORY_PLANS = deepFreeze({
    ch1: [['crest', 1], ['skyway', 2], ['cadence', 3]],
    ch2: [['skyway', 1], ['thermal', 3], ['thermal', 4]],
    ch3: [['crest', 1], ['cadence', 3], ['thermal', 4]],
    ch4: [['cadence', 2], ['skyway', 4], ['cadence', 6]],
    ch5: [['skyway', 1], ['thermal', 2], ['cadence', 3]]
});
/** @type {readonly MemoryKind[]} */
const FALLBACK_KINDS = Object.freeze(/** @type {MemoryKind[]} */ (['skyway', 'crest']));

/**
 * @param {number} acts
 * @returns {[MemoryKind, number][]}
 */
function defaultPlan(acts) {
    /** @type {[MemoryKind, number][]} */
    const plan = [];
    /** @type {MemoryKind[]} */
    const kinds = ['skyway', 'cadence', 'crest'];
    for (let i = 0; i < MEMORIES_PER_CHAPTER; i++) {
        plan.push([kinds[i], Math.max(1, Math.round((i + 1) * acts / (MEMORIES_PER_CHAPTER + 1)))]);
    }
    return plan;
}

// --- Placement per kind (base = world x of the act start) ---
// Flow V2: the deck memory keeps its place relative to the fork's end (22 u
// before it, i.e. act-local 152 on the historical fork); no fork, no memory.
/**
 * @param {StoryWorld} world
 * @param {number} base
 * @param {number} globalAct
 * @returns {Memory | null}
 */
function placeSkyway(world, base, globalAct) {
    const fork = world.fork ? world.fork(globalAct) : undefined;
    if (fork === null) return null;
    const x = fork ? fork.end - (SKYWAY_END - SKYWAY_MEMORY_LOCAL) : base + SKYWAY_MEMORY_LOCAL;
    const deck = world.deck(x);
    if (deck === null || deck === undefined || !Number.isFinite(deck)) return null;
    return { kind: 'skyway', route: 'skyway', x, y: deck + RIDER_FOOT + SKYWAY_MEMORY_LIFT };
}

// Just above every tap jump (charge 0, 7.2–20 m/s) taken from the run-up, so a
// tap jump misses it and a charged jump takes it. R4: the height follows the
// tap arcs themselves (take-off slope, look-ahead climb and distance included)
// instead of "4.4 above the highest ground of the last 30 u", which put a crest
// behind a far rise out of reach of full charges below ~10 m/s (ch1's first
// memory, 6.9 u above its ground). On flat ground both rules agree (4.45 vs 4.4).
/**
 * @param {GroundFn} ground
 * @param {number} x
 */
export function tapCeiling(ground, x) {
    let high = -Infinity;
    const near = x - MEMORY_REACH_X, far = x + MEMORY_REACH_X;
    for (let x0 = x - CREST_RUN_UP; x0 <= far; x0 += 1) {
        const y0 = ground(x0) + RIDER_FOOT;
        const slope = (ground(x0 + .25) - ground(x0 - .25)) * 2;
        for (let i = 0; i < CREST_SPEEDS.length; i++) {
            const v = CREST_SPEEDS[i];
            const x1 = x0 + v * JUMP_LOOKAHEAD;
            const ahead = (ground(x1 + .25) - ground(x1 - .25)) * 2;
            const vy = v > CREST_CLIMB_SPEED ? launchVelocity(v, Math.min(0, slope), 0)
                : Math.max(launchVelocity(v, slope, 0), launchVelocity(v, slope, 0, ahead));
            // Follow the arc until it meets the ground (as Simulation lands it);
            // keep its highest point inside the memory's x window.
            for (let d = 0; x0 + d <= far; d += 0.5) {
                const t = d / v;
                const y = y0 + vy * t - GRAVITY * 0.5 * t * t;
                if (d > 0.5 && y < ground(x0 + d) + RIDER_FOOT) break;
                if (x0 + d >= near && y > high) high = y;
                // The window's far edge (the loop step may skip it).
                if (x0 + d + 0.5 > far && x0 + d < far) {
                    const tf = (far - x0) / v;
                    high = Math.max(high, y0 + vy * tf - GRAVITY * 0.5 * tf * tf);
                }
            }
        }
    }
    return high;
}

// The crest slides within CREST_SLIDE of local 182 to the spot whose run-up
// asks the least lift: on a steep terrace the climb rule launches a fast tap as
// high as a full charge, so no height there separates the two jumps.
const CREST_SLIDE = Object.freeze([182, 180, 184, 178, 186, 176]);
export const CREST_CHECK_SPEEDS = Object.freeze([8.5, 11]);   // a full charge must take it at both

// Does a jump (full charge by default) from the run-up (30 u) at `speed` pass
// through the window? Arcs end where they meet the ground, as in Simulation.
/**
 * @param {GroundFn} ground
 * @param {Memory} memory
 * @param {number} speed
 * @param {number} [charge]
 */
export function chargedReach(ground, memory, speed, charge = 1) {
    const v = launchSpeed(speed, charge);
    for (let x0 = memory.x - 30; x0 < memory.x - 1; x0 += 0.5) {
        const slope = (ground(x0 + .25) - ground(x0 - .25)) * 2;
        const x1 = x0 + v * JUMP_LOOKAHEAD;
        const vy = launchVelocity(speed, slope, charge, (ground(x1 + .25) - ground(x1 - .25)) * 2);
        const y0 = ground(x0) + RIDER_FOOT;
        for (let d = 0.25; x0 + d <= memory.x + MEMORY_REACH_X; d += 0.25) {
            const t = d / v, y = y0 + vy * t - GRAVITY * 0.5 * t * t;
            if (y < ground(x0 + d) + RIDER_FOOT) break;
            if (memoryReach(memory, x0 + d, y, null)) return true;
        }
    }
    return false;
}

// Placement-time only: the arcs above re-read the same ground points many times.
/** @param {GroundFn} ground */
function memoGround(ground) {
    /** @type {Map<number, number>} */
    const cache = new Map();
    return (/** @type {number} */ x) => {
        let value = cache.get(x);
        if (value === undefined) {
            value = ground(x);
            cache.set(x, value);
        }
        return value;
    };
}

/**
 * @param {StoryWorld} world
 * @param {number} base
 * @param {number} [maxLocal]
 * @returns {Memory | null}
 */
function placeCrest(world, base, maxLocal = MAX_LOCAL) {
    const ground = memoGround(world.ground);
    /** @type {Memory | null} */
    let best = null, bestLift = Infinity;
    for (let i = 0; i < CREST_SLIDE.length; i++) {
        const local = CREST_SLIDE[i];
        if (local > maxLocal) continue;
        const x = base + local;
        const y = tapCeiling(ground, x) + MEMORY_REACH_Y + CREST_TAP_MARGIN;
        // Tie-break toward 182 (a quarter unit of lift per 2 u of slide).
        const lift = y - ground(x) + Math.abs(local - CREST_MEMORY_LOCAL) * 0.125;
        if (lift >= bestLift) continue;
        /** @type {Memory} */
        const memory = { kind: 'crest', route: null, x, y };
        // Reachable by construction, or not placed here (the plan falls back).
        if (!CREST_CHECK_SPEEDS.every(speed => chargedReach(ground, memory, speed))) continue;
        bestLift = lift;
        best = memory;
    }
    return best;
}

// Height of the canonical cadence hop (tap, in the middle of the window) at `x`.
/**
 * @param {StoryRail} rail
 * @param {number} x
 * @param {number} [speed]
 */
export function cadenceArc(rail, x, speed = CANONICAL_SPEED) {
    const hopX = rail.x1 - cadenceWindow(speed) * 0.5;
    const t = (x - hopX) / speed;
    return railY(rail, hopX) + RIDER_FOOT + railHopVelocity(0, speed) * t - GRAVITY * 0.5 * t * t;
}

// Rolling off the rail end without a hop (the line that must miss).
/**
 * @param {StoryRail} rail
 * @param {number} x
 * @param {number} [speed]
 */
export function rollOffArc(rail, x, speed = CANONICAL_SPEED) {
    const t = (x - rail.x1) / speed;
    return railY(rail, rail.x1) + RIDER_FOOT + railExitVelocity(rail, speed) * t - GRAVITY * 0.5 * t * t;
}

/**
 * @param {StoryWorld} world
 * @param {number} base
 * @param {number} act
 * @param {number} maxLocal
 * @returns {Memory | null}
 */
function placeCadence(world, base, act, maxLocal) {
    const rails = world.features(act)?.rails ?? [];
    // Preference: a parapet on the deck (skyway + rail), then open-air rails, then under the deck.
    /** @type {Memory | null} */
    let best = null;
    let bestRank = Infinity;
    for (let i = 0; i < rails.length; i++) {
        const rail = rails[i];
        if (rail.length < 12) continue;
        const x = rail.x1 + CADENCE_MEMORY_AFTER;
        const local = x - base;
        if (local < MIN_LOCAL || local > maxLocal) continue;
        const y = cadenceArc(rail, x) - 0.2;
        if (Math.abs(rollOffArc(rail, x) - y) <= MEMORY_REACH_Y) continue;
        const deck = world.deck(x);
        const surface = rail.route === 'skyway' ? deck : world.ground(x);
        if (typeof surface !== 'number' || !Number.isFinite(surface) || y < surface + RIDER_FOOT + MEMORY_REACH_Y + 0.1) continue;
        const underDeck = rail.route === 'ground' && typeof deck === 'number' && Number.isFinite(deck);
        if (underDeck && y + 0.6 > deck) continue;
        const rank = rail.route === 'skyway' ? 0 : underDeck ? 2 : 1;
        if (rank < bestRank) {
            bestRank = rank;
            best = { kind: 'cadence', route: rail.route, x, y, railId: rail.id };
        }
    }
    return best;
}

// Canonical wing line through a column: tap jump 4 u before it at the reference
// speed, a new press on entry, held until `untilX`. Returns the rider y there
// (or null if the line lands first).
/**
 * @param {StoryWorld} world
 * @param {StoryThermal} thermal
 * @param {number} untilX
 * @param {number} [speed]
 * @param {number} [lead]
 * @returns {number | null}
 */
export function wingLine(world, thermal, untilX, speed = CANONICAL_SPEED, lead = 4) {
    let x = thermal.x0 - lead, v = speed;
    let y = world.ground(x) + RIDER_FOOT, vy = 9 + Math.min(2, v * 0.07);
    let wing = false;
    for (let guard = 0; guard < 2400 && x < untilX; guard++) {
        const inside = wing && thermalAt(thermal, x, y, 0);
        if (wing) v = wingSpeed(v, inside, SIM_STEP);
        x += v * SIM_STEP;
        if (!wing) {
            vy -= GRAVITY * SIM_STEP;
            y += vy * SIM_STEP;
            if (x >= thermal.x0 && thermalAt(thermal, x, y, 0)) wing = true;
        } else {
            vy = wingVertical(vy, inside, inside ? thermalLift(thermal, y) : 0, SIM_STEP);
            y += vy * SIM_STEP;
        }
        if (y <= world.ground(x) + RIDER_FOOT) return null;
    }
    return y;
}

/**
 * @param {StoryWorld} world
 * @param {number} base
 * @param {number} act
 * @param {number} maxLocal
 * @returns {Memory | null}
 */
function placeThermal(world, base, act, maxLocal) {
    const thermals = world.features(act)?.thermals ?? [];
    for (let i = 0; i < thermals.length; i++) {
        const thermal = thermals[i];
        const x = thermal.x1 - 1;
        const local = x - base;
        if (local < MIN_LOCAL || local > maxLocal) continue;
        const line = wingLine(world, thermal, x);
        if (line === null) continue;
        const y = Math.min(line - 0.25, thermal.top - 1);
        // Above a tap jump's apex plus the window: the wing (or a full charge) is needed.
        if (y < world.ground(x) + RIDER_FOOT + THERMAL_MEMORY_MIN_LIFT) continue;
        return { kind: 'thermal', route: null, x, y, thermalId: thermal.id };
    }
    return null;
}

/**
 * @param {MemoryKind} kind
 * @param {StoryWorld} world
 * @param {number} start
 * @param {number} localAct
 * @param {number} globalAct
 * @param {number} maxLocal
 * @returns {Memory | null}
 */
function placeKind(kind, world, start, localAct, globalAct, maxLocal) {
    const base = start + localAct * ACT_LENGTH;
    switch (kind) {
        case 'skyway': return placeSkyway(world, base, globalAct);
        case 'crest': return placeCrest(world, base, maxLocal);
        case 'cadence': return placeCadence(world, base, globalAct, maxLocal);
        case 'thermal': return placeThermal(world, base, globalAct, maxLocal);
        default: return null;
    }
}

/**
 * @param {number} preferred
 * @param {number} acts
 * @param {Set<number>} used
 */
function actOrder(preferred, acts, used) {
    const order = [];
    for (let a = acts > 1 ? 1 : 0; a < acts; a++) if (!used.has(a)) order.push(a);
    if (!order.length) for (let a = acts > 1 ? 1 : 0; a < acts; a++) order.push(a);
    return order.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);
}

// Three memories for one chapter segment starting at world x `start` (a multiple of ACT_LENGTH).
/**
 * @param {StoryChapterSpec} chapter
 * @param {number} start
 * @param {StoryWorld} world
 * @param {number} [acts]
 * @param {number} [slotBase]
 * @returns {PlacedMemory[]}
 */
export function placeMemories(chapter, start, world, acts = chapter.acts, slotBase = 0) {
    const plan = MEMORY_PLANS[chapter.id] ?? defaultPlan(acts);
    const firstAct = Math.round(start / ACT_LENGTH);
    /** @type {Set<number>} */
    const used = new Set();
    /** @type {Set<string>} */
    const taken = new Set();
    /** @type {PlacedMemory[]} */
    const memories = [];
    const count = Math.min(MEMORIES_PER_CHAPTER, chapter.memories ?? MEMORIES_PER_CHAPTER);
    for (let index = 0; index < count; index++) {
        const [kind, preferred] = plan[index] ?? plan[plan.length - 1];
        /** @type {Memory | null} */
        let placed = null;
        let placedAct = -1;
        for (const kinds of [[kind], FALLBACK_KINDS]) {
            for (const candidate of kinds) {
                for (const act of actOrder(Math.min(acts - 1, preferred), acts, used)) {
                    if (taken.has(`${candidate}:${act}`)) continue;
                    placed = placeKind(candidate, world, start, act, firstAct + act,
                        act === acts - 1 ? LAST_ACT_MAX_LOCAL : MAX_LOCAL);
                    if (placed) {
                        placedAct = act;
                        taken.add(`${candidate}:${act}`);
                        break;
                    }
                }
                if (placed) break;
            }
            if (placed) break;
        }
        if (!placed) continue;
        used.add(placedAct);
        memories.push({ ...placed, id: `${chapter.id}:m${index}`, chapterId: chapter.id, index,
            slot: slotBase + index, act: firstAct + placedAct, local: placed.x - start - placedAct * ACT_LENGTH });
    }
    return memories.sort((a, b) => a.x - b.x);
}

// Beats in world x: { chapterId, beat (id), kind, x }.
/**
 * @param {StoryChapterSpec} chapter
 * @param {number} start
 * @returns {BeatPosition[]}
 */
export function beatPositions(chapter, start) {
    return (chapter.beats ?? []).map(beat => ({ chapterId: chapter.id, beat: beat.id, kind: beat.kind,
        x: start + beat.act * ACT_LENGTH + beat.local }));
}

// Maps Sequence segments ([{ levelId, acts, start?, end?, chapterId? }]) onto catalog
// chapters. startChapter: chapter id or catalog index of segments[0] (optional).
/**
 * @param {{ levelId?: string, acts?: number, start?: number, end?: number, chapterId?: string | null }[] | null | undefined} segments
 * @param {StoryChapterSpec[]} catalog
 * @param {string | number | null} [startChapter]
 * @returns {VoyageEntry[]}
 */
export function voyageChapters(segments, catalog, startChapter = null) {
    let startIndex = -1;
    if (typeof startChapter === 'number') startIndex = startChapter;
    else if (typeof startChapter === 'string') startIndex = catalog.findIndex(chapter => chapter.id === startChapter);
    /** @type {Set<string>} */
    const used = new Set();
    /** @type {VoyageEntry[]} */
    const out = [];
    let cursor = 0;
    (segments ?? []).forEach((segment, i) => {
        let chapter = segment.chapterId ? catalog.find(entry => entry.id === segment.chapterId) : null;
        if (!chapter && startIndex >= 0) chapter = catalog[startIndex + i] ?? null;
        if (chapter && segment.levelId && chapter.levelId !== segment.levelId) chapter = null;
        chapter ??= catalog.find(entry => entry.levelId === segment.levelId && !used.has(entry.id)) ?? null;
        const acts = segment.acts ?? chapter?.acts ?? 1;
        const start = typeof segment.start === 'number' && Number.isFinite(segment.start) ? segment.start : cursor;
        const end = typeof segment.end === 'number' && Number.isFinite(segment.end) ? segment.end : start + acts * ACT_LENGTH;
        cursor = end;
        if (!chapter) return;
        used.add(chapter.id);
        out.push({ chapter, start, end, acts, catalogIndex: catalog.indexOf(chapter) });
    });
    return out;
}

// Full Voyage layout. entries: voyageChapters(...) output.
/**
 * @param {VoyageEntry[]} entries
 * @param {StoryWorld} world
 * @returns {Story}
 */
export function buildStory(entries, world) {
    /** @type {StoryChapter[]} */
    const chapters = [];
    /** @type {BeatPosition[]} */
    const beats = [];
    /** @type {PlacedMemory[]} */
    const memories = [];
    let slot = 0;
    for (const entry of entries) {
        const placed = placeMemories(entry.chapter, entry.start, world, entry.acts, slot);
        slot += MEMORIES_PER_CHAPTER;
        const chapterBeats = beatPositions(entry.chapter, entry.start);
        chapters.push({ id: entry.chapter.id, catalogIndex: entry.catalogIndex, start: entry.start, end: entry.end,
            acts: entry.acts, memories: placed, beats: chapterBeats });
        beats.push(...chapterBeats);
        memories.push(...placed);
    }
    beats.sort((a, b) => a.x - b.x);
    return deepFreeze({ chapters, beats, memories, slots: slot, length: chapters.at(-1)?.end ?? 0 });
}

// Sequence index of the chapter containing x (clamped to the first / last one).
/**
 * @param {Story | null | undefined} story
 * @param {number} x
 */
export function chapterIndexAt(story, x) {
    const chapters = story?.chapters;
    if (!chapters?.length) return -1;
    for (let i = 0; i < chapters.length; i++) if (x < chapters[i].end) return i;
    return chapters.length - 1;
}

// Route-aware proximity (the deck line only counts on the deck).
/**
 * @param {Pick<Memory, 'x' | 'y' | 'route'>} memory
 * @param {number} x
 * @param {number} y
 * @param {string | null} route
 */
export function memoryReach(memory, x, y, route) {
    return Math.abs(memory.x - x) <= MEMORY_REACH_X && Math.abs(memory.y - y) <= MEMORY_REACH_Y
        && (!memory.route || memory.route === route);
}
