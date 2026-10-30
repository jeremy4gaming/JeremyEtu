// @ts-check
// Horizons 2.0 feature placement and contact rules (pure, deterministic, R2).
// No DOM, audio or Three.js: Simulation reads the rules, World renders the same
// objects. Everything derives from (level, act index), so distant acts are
// identical whatever the loading order, and results are cached per level.
//
// Mechanics (research/mechanics.md §3.1–3.3, vision.md):
// - Chant de pierre: straight stone rails on architecture (lintels, beams, canal
//   lips, aqueduct parapets). Land on one from above to latch; every 4 u joint
//   rings a note; hop off inside the last-joint window for a cadence.
// - Saisie: a short tap in the air near upright is a grab (isGrabTap).
// - Souffles: visible thermal columns; a new press inside one opens the wing.
//
// Placement per act (act-local x, act length 240; act 0 stays verb-free):
//   zone A [12, 36]    ruins lintel (act >= 1), other biomes a beam at act >= 4
//                      (30 %), else a second thermal at act >= 6 (30 %)
//   lower  [94, 144]   one rail under the passage deck (act >= 1); at act >= 5,
//                      30 %, a two-rail "phrase" with a 5–7 u gap
//   deck   [100, 146]  a parapet above the skyway deck (act >= 2; ruins 85 %,
//                      others 45 %); ruins parapets run up to 44 u
//   zone B [184, 228]  a thermal (act >= 3; always at difficulty >= 3, else 60 %),
//                      otherwise a rail (ruins, or 40 % at act >= 3)
// Forbidden: act seams [0, 8] / [232, 240], the fork [56, 90], under the deck
// for thermals. Demands are >= 40 u apart and rail ends leave >= 8 u clear.
//
// Voyage (R2b): every `level` argument may also be a Sequence (Sequence.js).
// An act then uses its own segment's level (salt, surface, difficulty, arch),
// its segment-local act index for rolls and gates (a chapter's act 0 stays
// verb-free, and a chapter is identical whatever the start chapter), and the
// sequence's blended terrain; ids and x stay global. Cached per source object.
//
// Flow V2 (seeded levels, Terrain.seededLevel): the same kinds of demand follow
// the generated act (WorldSequence.actLayout) instead of fixed windows:
//   zone A   before the fork approach (fork start − 44), flat-ish ground
//   lower    under the deck [fork start + ramp + 8, fork end − ramp − 2]
//   deck     parapet over [fork start + 38, fork end − 28] (never across a deck gap)
//   zone B   after the fork (+10) to 228 (or 130–228 when the act has no fork)
//   thermals over each chasm first (jump the lip, open the wing: the combo),
//            else a zone-B column; top = the higher lip + THERMAL_HEIGHT
// Rails never cross an obstacle (± 3 u) or a void; demands stay >= 40 u apart.
import { ACT_LENGTH, SKYWAY_START, SKYWAY_END, biomeKind, hash, skywayHeight, actLayout, GRAVITY as BASE_GRAVITY,
    SPEED_CAP as FLOW_SPEED_CAP } from './WorldSequence.js';
import { terrainHeight } from './Terrain.js';

/**
 * @typedef {import('./Terrain.js').Level} JourneyLevel
 * @typedef {{ segmentAt: unknown, terrainHeight: (x: number) => number, levelOfAct: (act: number) => JourneyLevel, localAct: (act: number) => number }} SequenceSource
 * @typedef {JourneyLevel | SequenceSource} FeatureSource
 * @typedef {Readonly<{ id: number, act: number, kind: 'rail', route: string, surface: string,
 *   x0: number, x1: number, y0: number, y1: number, slope: number, length: number, joints: number,
 *   phase: number, plinth: number, telegraph: number }>} Rail
 * @typedef {Readonly<{ id: number, act: number, kind: 'thermal', x0: number, x1: number, center: number,
 *   width: number, base: number, top: number, telegraph: number, gap?: boolean }>} Thermal
 * @typedef {Readonly<{ rails: readonly Rail[], thermals: readonly Thermal[] }>} ActFeatures
 * @typedef {{ x0: number, x1: number, y0: number, slope: number }} RailFit
 * @typedef {{ x0: number, x1: number, lipY0: number, lipY1: number }} FeatureGap
 * @typedef {{ x: number, x0: number, x1: number }} FeatureRock
 * @typedef {{ start: number, end: number, ramp: number }} FeatureFork
 * @typedef {{ rocks: readonly FeatureRock[], gaps: readonly FeatureGap[], fork: FeatureFork | null }} FeatureLayout
 */

// --- Tolerances and numbers (explicit, testable; favour the player) ---
// Airborne gravity at 7.2–20 m/s (WorldSequence.airGravity floats faster riders;
// the wing keeps this value). Rails and the wing keep the 7.2 floor (a slower
// rider is never pushed up to it) and share the Flow cap (Horizons 3.0 V1).
export const GRAVITY = BASE_GRAVITY;
export const SPEED_FLOOR = 7.2;
export const SPEED_CAP = FLOW_SPEED_CAP;
export const RIDER_FOOT = 0.45;          // rider origin above the surface it rides
export const RAIL_JOINT = 4;             // u between singing joints
export const RAIL_LATCH_TOLERANCE = 0.35; // u above the rail top that still latches
export const RAIL_ENTRY_MARGIN = 0.3;    // latch window starts x0 + margin
export const RAIL_EXIT_MARGIN = 1.0;     // ... and ends x1 - margin
export const RAIL_ALIGNMENT = 1.3;       // rad from upright (= Combo DIFFICULT_ALIGNMENT)
export const RAIL_FRICTION = 0.08;       // vs 0.22 on sand; holding never brakes on stone
export const RAIL_PLINTH_LEAD = 12;      // u: low plinth before x0 (portrait lead-in telegraph)
export const CADENCE_MIN = 3;            // u: last-joint window is max(3 u, 0.22 s × speed)
export const CADENCE_TIME = 0.22;
export const GRAB_MIN_AIR = 0.23;        // s of air time at the press (same as the spin delay)
export const GRAB_MAX_ANGLE = 0.6;       // rad: near upright only; mid-flip taps stay nudges
export const GRAB_TAP = 0.16;            // s: released within this is a tap
export const GRAB_POSE = 0.4;            // s of grab pose
export const GRAB_REWIND = 0.15;         // s to ease the tap's rotation back
export const GRAB_MAX = 3;               // grabs per jump
export const THERMAL_HEIGHT = 12;        // column top above its local ground
export const THERMAL_FADE = 2;           // lift fades over the top 2 u
export const THERMAL_EDGE = 0.5;         // u of tolerance for opening the wing
export const THERMAL_TELEGRAPH_TIME = 1.5; // s of warning ahead of a column ...
export const THERMAL_TELEGRAPH_MIN = 18;   // ... and never less than 18 u
export const WING_LIFT = 36;             // m/s² inside a column (net +16 with gravity)
export const WING_RISE_MAX = 6;          // m/s
export const WING_GRAVITY_SCALE = 0.28;  // outside a column, wing held
export const WING_SINK_MAX = 2.4;        // m/s
export const WING_SINK_RECOVERY = 14;    // m/s² toward the sink cap when opened falling fast
export const WING_DRAG_INSIDE = 1.5;     // m/s² horizontal
export const WING_DRAG_OUTSIDE = 0.35;
export const WING_UPRIGHT_RATE = 8;      // rad/s ease to upright once open

const NOTE_CONTOUR = Object.freeze([0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7]);
const CADENCE_NOTE = 4;                  // last joint asks (dominant); the cadence answers
/** @type {Readonly<Record<string, string>>} */
const SURFACES = Object.freeze({ desert: 'beam', canyon: 'bridge', oasis: 'canal', ruins: 'lintel' });
/** @type {Readonly<Record<string, number>>} */
const FEATURE_SALT = Object.freeze({ desert: 311, canyon: 353, oasis: 397, ruins: 431 });
/** @type {ActFeatures} */
const EMPTY = Object.freeze({ rails: Object.freeze([]), thermals: Object.freeze([]) });

// --- Placement ---
const CACHE_SIZE = 64;
/** @type {WeakMap<object, ({ act: number, features: ActFeatures } | undefined)[]>} */
const caches = new WeakMap();

// Frozen { rails, thermals } for one act; bounded direct-mapped cache per level
// (or per sequence).
/**
 * @param {FeatureSource | null | undefined} level
 * @param {number} actIndex
 * @returns {ActFeatures}
 */
export function actFeatures(level, actIndex) {
    if (!level || !(actIndex >= 1)) return EMPTY;
    const index = Math.floor(actIndex);
    let cache = caches.get(level);
    if (!cache) {
        cache = new Array(CACHE_SIZE);
        caches.set(level, cache);
    }
    const slot = index % CACHE_SIZE;
    const hit = cache[slot];
    if (hit?.act === index) return hit.features;
    const features = buildAct(level, index);
    cache[slot] = { act: index, features };
    return features;
}

// Rails overlapping [x0, x1] (their plinth lead-in included), written into `out`.
/**
 * @param {FeatureSource | null | undefined} level
 * @param {number} x0
 * @param {number} x1
 * @param {Rail[]} [out]
 */
export function railsInRange(level, x0, x1, out = []) {
    out.length = 0;
    if (!level || !(x1 >= x0)) return out;
    const first = Math.max(0, Math.floor((x0 - 1) / ACT_LENGTH));
    const last = Math.max(0, Math.floor((x1 + RAIL_PLINTH_LEAD + 1) / ACT_LENGTH));
    for (let act = first; act <= last; act++) {
        const rails = actFeatures(level, act).rails;
        for (let i = 0; i < rails.length; i++) {
            const rail = rails[i];
            if (rail.x1 >= x0 && rail.plinth - 1 <= x1) out.push(rail);
        }
    }
    return out;
}

/**
 * @param {FeatureSource | null | undefined} level
 * @param {number} x0
 * @param {number} x1
 * @param {Thermal[]} [out]
 */
export function thermalsInRange(level, x0, x1, out = []) {
    out.length = 0;
    if (!level || !(x1 >= x0)) return out;
    const first = Math.max(0, Math.floor(x0 / ACT_LENGTH));
    const last = Math.max(0, Math.floor(x1 / ACT_LENGTH));
    for (let act = first; act <= last; act++) {
        const thermals = actFeatures(level, act).thermals;
        for (let i = 0; i < thermals.length; i++) {
            const thermal = thermals[i];
            if (thermal.x1 >= x0 && thermal.x0 <= x1) out.push(thermal);
        }
    }
    return out;
}

/**
 * @param {FeatureSource} source
 * @param {number} globalAct
 * @returns {ActFeatures}
 */
function buildAct(source, globalAct) {
    // A plain level keeps the historical path: local act = act, terrain = level's.
    const sequence = source.segmentAt ? /** @type {SequenceSource} */ (source) : null;
    const level = sequence ? sequence.levelOfAct(globalAct) : /** @type {JourneyLevel} */ (source);
    const act = sequence ? sequence.localAct(globalAct) : globalAct;
    if (!(act >= 1)) return EMPTY;
    if (level.plan) return buildGeneratedAct(source, globalAct, level, act);
    const kind = biomeKind(level.id);
    const salt = FEATURE_SALT[kind];
    /** @param {number} slot */
    const roll = slot => hash(act * 16 + slot, salt);
    const base = globalAct * ACT_LENGTH;
    const ground = new Float64Array(ACT_LENGTH + 1);
    for (let i = 0; i <= ACT_LENGTH; i++) ground[i] = terrainHeight(source, base + i);
    /** @type {Rail[]} */
    const rails = [];
    /** @type {Thermal[]} */
    const thermals = [];
    const ruins = kind === 'ruins';
    const surface = SURFACES[kind];
    /**
     * @param {RailFit | null} fit
     * @param {number} slot
     * @param {string} route
     * @param {string} railSurface
     */
    const addRail = (fit, slot, route, railSurface) => {
        if (fit) rails.push(makeRail(globalAct, slot, fit, route, railSurface, roll(9 + slot)));
        return fit;
    };

    // Zone A: lintels between the ruins terraces; beams or a thermal elsewhere.
    /** @type {RailFit | null} */
    let zoneA = null;
    if ((ruins && roll(6) < 0.85) || (!ruins && act >= 4 && roll(6) < 0.3)) {
        zoneA = addRail(fitRail(ground, 12, 36, 36, [24, 20, 16, 14, 12], 0.9, 3.2, 0.45), 4, 'ground', surface);
    }
    if (!zoneA && act >= 6 && roll(7) < 0.3) thermals.push(makeThermal(source, globalAct, 6, 20 + roll(8) * 10, roll(10), ground));

    // Lower route under the passage (the lower line gains its own expression).
    const longest = act === 1 ? 28 : [20, 24, 28][Math.floor(roll(1) * 3)];
    const lengths = [28, 24, 20, 16, 14, 12].filter(length => length <= longest);
    const clearance = act === 1 ? 0.8 : 0.8 + roll(11) * 0.4;
    const lower = addRail(fitRail(ground, 94, 144, 144, lengths, clearance, 2.2, 0.45), 0, 'ground', surface);
    if (lower && act >= 5 && roll(2) < 0.3) {
        const start = lower.x1 + 5;
        addRail(fitRail(ground, start, Math.min(146, start + 18), start + 2, [16, 14, 12], clearance, 2.2, 0.45),
            1, 'ground', surface);
    }

    // Parapet above the skyway deck (the aqueduct itself sings in the ruins).
    if (act >= 2 && roll(3) < (ruins ? 0.85 : 0.45)) {
        const deck = new Float64Array(ACT_LENGTH + 1).fill(Number.NaN);
        for (let i = SKYWAY_START; i < SKYWAY_END; i++) deck[i] = skywayHeight(level, base + i, ground[i]) ?? Number.NaN;
        addRail(fitRail(deck, 100, 146, 146, ruins ? [44, 40, 36, 32, 28, 24, 20] : [32, 28, 24, 20, 16], 1.1, 2.6, 0.3),
            2, 'skyway', 'parapet');
    }

    // Zone B: a thermal after the passage, or a last rail.
    const thermalB = act >= 3 && ((level.difficulty ?? 1) >= 3 || roll(4) < 0.6);
    if (thermalB) thermals.push(makeThermal(source, globalAct, 5, 192 + roll(5) * 24, roll(12), ground));
    else if ((ruins && act >= 1) || (act >= 3 && roll(5) < 0.4)) {
        addRail(fitRail(ground, 184, 228, 228, [28, 24, 20, 16, 14, 12], 0.9, 3.2, 0.45), 3, 'ground', surface);
    }
    rails.sort((a, b) => a.x0 - b.x0);
    thermals.sort((a, b) => a.x0 - b.x0);
    return Object.freeze({ rails: Object.freeze(rails), thermals: Object.freeze(thermals) });
}

// Flow V2: demands of a generated act (see the header). Rolls use the same
// salts and slots as the historical path, so the variety stays per biome.
/**
 * @param {FeatureSource} source
 * @param {number} globalAct
 * @param {JourneyLevel} level
 * @param {number} act
 * @returns {ActFeatures}
 */
function buildGeneratedAct(source, globalAct, level, act) {
    /** @type {FeatureLayout | null} */
    const layout = actLayout(source, globalAct);
    if (!layout) return EMPTY;
    const kind = biomeKind(level.id);
    const salt = FEATURE_SALT[kind];
    /** @param {number} slot */
    const roll = slot => hash(act * 16 + slot, salt);
    const base = globalAct * ACT_LENGTH;
    const ground = new Float64Array(ACT_LENGTH + 1);
    for (let i = 0; i <= ACT_LENGTH; i++) ground[i] = terrainHeight(source, base + i);
    // Obstacles and voids are no place for a rail (NaN = rejected by fitRail).
    const free = Float64Array.from(ground);
    /**
     * @param {number} x0
     * @param {number} x1
     */
    const block = (x0, x1) => {
        for (let i = Math.max(0, Math.floor(x0 - base)); i <= Math.min(ACT_LENGTH, Math.ceil(x1 - base)); i++) free[i] = Number.NaN;
    };
    for (const rock of layout.rocks) block(rock.x0 - 3, rock.x1 + 3);
    for (const gap of layout.gaps) block(gap.x0 - 1, gap.x1 + 1);
    /** @type {Rail[]} */
    const rails = [];
    /** @type {Thermal[]} */
    const thermals = [];
    const ruins = kind === 'ruins';
    const surface = SURFACES[kind];
    /**
     * @param {RailFit | null} fit
     * @param {number} slot
     * @param {string} route
     * @param {string} railSurface
     */
    const addRail = (fit, slot, route, railSurface) => {
        if (fit) rails.push(makeRail(globalAct, slot, fit, route, railSurface, roll(9 + slot)));
        return fit;
    };
    const fork = layout.fork;
    const start = fork ? fork.start - base : 0, end = fork ? fork.end - base : 0, ramp = fork ? fork.ramp : 0;

    const zoneAEnd = fork ? Math.min(start - 44, 110) : 104;
    if (zoneAEnd - 12 >= 14 && ((ruins && roll(6) < 0.85) || (!ruins && act >= 3 && roll(6) < 0.35))) {
        addRail(fitRail(free, 12, zoneAEnd, zoneAEnd, [24, 20, 16, 14, 12], 0.9, 3.2, 0.45), 4, 'ground', surface);
    }
    if (fork) {
        const longest = act === 1 ? 28 : [20, 24, 28][Math.floor(roll(1) * 3)];
        const lengths = [28, 24, 20, 16, 14, 12].filter(length => length <= longest);
        const clearance = act === 1 ? 0.8 : 0.8 + roll(11) * 0.4;
        const from = start + ramp + 8, to = end - ramp - 2;
        const lower = to - from >= 12 ? addRail(fitRail(free, from, to, to, lengths, clearance, 2.2, 0.45), 0, 'ground', surface) : null;
        if (lower && act >= 5 && roll(2) < 0.3) {
            const next = lower.x1 + 5;
            addRail(fitRail(free, next, Math.min(to + 2, next + 18), next + 2, [16, 14, 12], clearance, 2.2, 0.45),
                1, 'ground', surface);
        }
        if (act >= 2 && roll(3) < (ruins ? 0.85 : 0.45)) {
            const deck = new Float64Array(ACT_LENGTH + 1).fill(Number.NaN);
            for (let i = start; i < end; i++) deck[i] = skywayHeight(source, base + i, ground[i]) ?? Number.NaN;
            const d0 = start + 38, d1 = end - 28;
            if (d1 - d0 >= 16) addRail(fitRail(deck, d0, d1, d1, ruins ? [44, 40, 36, 32, 28, 24, 20] : [32, 28, 24, 20, 16],
                1.1, 2.6, 0.3), 2, 'skyway', 'parapet');
        }
    }
    const zoneB = fork ? end + 10 : 130;
    for (let g = 0; g < layout.gaps.length && g < 2; g++) {
        if (act >= 2) thermals.push(makeGapThermal(globalAct, 6 + g, layout.gaps[g], roll(12 + g), ground, base));
    }
    const thermalB = !thermals.length && act >= 3 && ((level.difficulty ?? 1) >= 3 || roll(4) < 0.6) && 222 - zoneB >= 12;
    if (thermalB) {
        const center = zoneB + 6 + roll(5) * (222 - zoneB - 12);
        if (!layout.rocks.some(rock => Math.abs(rock.x - base - center) < 8)) {
            thermals.push(makeThermal(source, globalAct, 5, center, roll(12), ground));
        }
    } else if (228 - zoneB >= 14 && ((ruins && act >= 1) || (act >= 3 && roll(5) < 0.4))) {
        addRail(fitRail(free, zoneB, 228, 228, [28, 24, 20, 16, 14, 12], 0.9, 3.2, 0.45), 3, 'ground', surface);
    }
    // Demands >= 40 u apart (the second rail of a lower phrase belongs to it).
    const demands = [...rails.filter(rail => rail.route === 'ground' && rail.id % 8 !== 1), ...thermals]
        .sort((a, b) => a.x0 - b.x0);
    /** @type {Set<Rail | Thermal>} */
    const dropped = new Set();
    let last = -Infinity;
    for (const demand of demands) {
        if (demand.x0 - last < 40) dropped.add(demand);
        else last = demand.x0;
    }
    const keptRails = rails.filter(rail => !dropped.has(rail)
        && !(rail.id % 8 === 1 && rails.some(other => other.id === rail.id - 1 && dropped.has(other))));
    const keptThermals = thermals.filter(thermal => !dropped.has(thermal));
    keptRails.sort((a, b) => a.x0 - b.x0);
    keptThermals.sort((a, b) => a.x0 - b.x0);
    return Object.freeze({ rails: Object.freeze(keptRails), thermals: Object.freeze(keptThermals) });
}

// A column over a chasm: from the pit up to the higher lip + THERMAL_HEIGHT.
/**
 * @param {number} act
 * @param {number} slot
 * @param {FeatureGap} gap
 * @param {number} widthRoll
 * @param {Float64Array} ground
 * @param {number} base
 * @returns {Thermal}
 */
function makeGapThermal(act, slot, gap, widthRoll, ground, base) {
    const width = 8 + widthRoll * 4, center = (gap.x0 + gap.x1) / 2;
    let low = Infinity;
    for (let i = Math.max(0, Math.floor(center - width / 2 - base)); i <= Math.min(ACT_LENGTH, Math.ceil(center + width / 2 - base)); i++) {
        low = Math.min(low, ground[i]);
    }
    return Object.freeze({
        id: act * 8 + slot, act, kind: 'thermal',
        x0: center - width / 2, x1: center + width / 2, center, width,
        base: low, top: Math.max(gap.lipY0, gap.lipY1) + THERMAL_HEIGHT, telegraph: THERMAL_TELEGRAPH_MIN, gap: true
    });
}

// Best straight line over `samples` (1 u apart, act-local): start in
// [from, maxStart], end <= to, the longest length that fits first. The line
// sits `clearance` above the highest surface point relative to its chord, never
// more than `maxHeight` above the surface (a beam may span a dip on posts) and
// at most RAIL_ENTRY_HEIGHT above it over its first RAIL_ENTRY_SPAN u, so the
// approach always reads as reachable.
// The approach (the RAIL_APPROACH_SPAN u before x0) must also sit within
// RAIL_APPROACH_HEIGHT of the rail's start, or a rising rail out of a hollow
// could not be reached by an uncharged jump at the travel floor.
export const RAIL_ENTRY_HEIGHT = 1.6;
const RAIL_ENTRY_SPAN = 6;
export const RAIL_APPROACH_HEIGHT = 2;
const RAIL_APPROACH_SPAN = 8;

const SLOPE_OFFSETS = Object.freeze([0, -0.08, 0.08, -0.16, 0.16, -0.24, 0.24]);

/**
 * @param {ArrayLike<number>} samples
 * @param {number} from
 * @param {number} to
 * @param {number} maxStart
 * @param {readonly number[]} lengths
 * @param {number} clearance
 * @param {number} maxHeight
 * @param {number} maxSlope
 * @returns {RailFit | null}
 */
function fitRail(samples, from, to, maxStart, lengths, clearance, maxHeight, maxSlope) {
    for (const length of lengths) {
        /** @type {RailFit | null} */
        let best = null;
        let bestScore = Infinity;
        for (let start = from; start <= maxStart && start + length <= to; start += 2) {
            const end = start + length;
            const y0 = samples[start], y1 = samples[end];
            if (!Number.isFinite(y0) || !Number.isFinite(y1)) continue;
            const chord = (y1 - y0) / length;
            for (const offset of SLOPE_OFFSETS) {
                const slope = chord + offset;
                if (Math.abs(slope) > maxSlope) continue;
                let low = Infinity, high = -Infinity, entryLow = Infinity, valid = true;
                for (let i = start; i <= end; i++) {
                    const value = samples[i];
                    if (!Number.isFinite(value)) { valid = false; break; }
                    const residual = value - (y0 + slope * (i - start));
                    if (residual < low) low = residual;
                    if (residual > high) high = residual;
                    if (i <= start + RAIL_ENTRY_SPAN && residual < entryLow) entryLow = residual;
                }
                if (!valid || high - low + clearance > maxHeight
                    || high - entryLow + clearance > RAIL_ENTRY_HEIGHT) continue;
                const top = y0 + high + clearance;
                for (let i = Math.max(0, start - RAIL_APPROACH_SPAN); i < start && valid; i++) {
                    if (Number.isFinite(samples[i]) && top - samples[i] > RAIL_APPROACH_HEIGHT) valid = false;
                }
                if (!valid) continue;
                const score = high - low + Math.abs(slope) * 0.6 + Math.abs(offset);
                if (score < bestScore) {
                    bestScore = score;
                    best = { x0: start, x1: end, y0: y0 + high + clearance, slope };
                }
            }
        }
        if (best) return best;
    }
    return null;
}

/**
 * @param {number} act
 * @param {number} slot
 * @param {RailFit} fit
 * @param {string} route
 * @param {string} surface
 * @param {number} phase
 * @returns {Rail}
 */
function makeRail(act, slot, fit, route, surface, phase) {
    const base = act * ACT_LENGTH;
    const length = fit.x1 - fit.x0;
    const x0 = base + fit.x0, x1 = base + fit.x1;
    return Object.freeze({
        id: act * 8 + slot, act, kind: 'rail', route, surface,
        x0, x1, y0: fit.y0, y1: fit.y0 + fit.slope * length, slope: fit.slope, length,
        joints: Math.max(1, Math.floor((length - 0.5) / RAIL_JOINT)),
        phase: Math.floor(phase * NOTE_CONTOUR.length),
        plinth: x0 - RAIL_PLINTH_LEAD, telegraph: RAIL_PLINTH_LEAD
    });
}

/**
 * @param {FeatureSource} source
 * @param {number} act
 * @param {number} slot
 * @param {number} center
 * @param {number} widthRoll
 * @param {Float64Array} ground
 * @returns {Thermal}
 */
function makeThermal(source, act, slot, center, widthRoll, ground) {
    const width = 8 + widthRoll * 4;
    const from = Math.max(0, Math.floor(center - width / 2)), to = Math.min(ACT_LENGTH, Math.ceil(center + width / 2));
    let low = Infinity;
    for (let i = from; i <= to; i++) low = Math.min(low, ground[i]);
    const base = act * ACT_LENGTH;
    const middle = terrainHeight(source, base + center);
    return Object.freeze({
        id: act * 8 + slot, act, kind: 'thermal',
        x0: base + center - width / 2, x1: base + center + width / 2, center: base + center, width,
        base: low, top: middle + THERMAL_HEIGHT, telegraph: THERMAL_TELEGRAPH_MIN
    });
}

// --- Rail rules ---
/**
 * @param {Pick<Rail, 'y0' | 'slope' | 'x0'>} rail
 * @param {number} x
 */
export function railY(rail, x) {
    return rail.y0 + rail.slope * (x - rail.x0);
}

// Descending swept contact from above: the previous step's feet were over the
// rail top and this step is at most RAIL_LATCH_TOLERANCE above it. Misaligned
// riders (> RAIL_ALIGNMENT) pass through and resolve on the ground as usual.
/**
 * @param {Pick<Rail, 'y0' | 'slope' | 'x0' | 'x1'>} rail
 * @param {number} previousX
 * @param {number} previousY
 * @param {number} x
 * @param {number} y
 * @param {number} vy
 * @param {number} alignment
 */
export function railLatch(rail, previousX, previousY, x, y, vy, alignment) {
    if (!(vy < 0) || alignment > RAIL_ALIGNMENT) return false;
    if (x < rail.x0 + RAIL_ENTRY_MARGIN || x > rail.x1 - RAIL_EXIT_MARGIN) return false;
    return previousY >= railY(rail, previousX) + RIDER_FOOT
        && y <= railY(rail, x) + RIDER_FOOT + RAIL_LATCH_TOLERANCE;
}

/**
 * @param {number} speed
 * @param {number} slope
 * @param {number} dt
 * @param {number} [cap]
 */
export function railTravelSpeed(speed, slope, dt, cap = SPEED_CAP) {
    const next = speed + (-slope * 11 - RAIL_FRICTION) * dt;
    return Math.max(Math.min(speed, SPEED_FLOOR), Math.min(Math.max(speed, cap), next));
}

/**
 * @param {number} charge
 * @param {number} speed
 */
export function railHopVelocity(charge, speed) {
    return 7.8 + 4.2 * charge + Math.min(2, 0.07 * speed);
}

/**
 * @param {Pick<Rail, 'slope'>} rail
 * @param {number} speed
 */
export function railExitVelocity(rail, speed) {
    return Math.max(2, 0.14 * speed) + rail.slope * speed;
}

/** @param {number} speed */
export function cadenceWindow(speed) {
    return Math.max(CADENCE_MIN, CADENCE_TIME * speed);
}

/**
 * @param {Pick<Rail, 'x1'>} rail
 * @param {number} x
 * @param {number} speed
 */
export function inCadenceWindow(rail, x, speed) {
    return rail.x1 - x <= cadenceWindow(speed);
}

// 0 before the first joint, then 1..rail.joints.
/**
 * @param {Pick<Rail, 'joints' | 'x0'>} rail
 * @param {number} x
 */
export function jointIndex(rail, x) {
    return Math.max(0, Math.min(rail.joints, Math.floor((x - rail.x0) / RAIL_JOINT)));
}

// Scale degree (0 = tonic .. 7 = octave) of a joint; the last joint always asks
// the dominant so the cadence can answer.
/**
 * @param {Pick<Rail, 'joints' | 'phase'>} rail
 * @param {number} index
 */
export function jointNote(rail, index) {
    if (index >= rail.joints) return CADENCE_NOTE;
    return NOTE_CONTOUR[(Math.max(1, index) - 1 + rail.phase) % NOTE_CONTOUR.length];
}

// --- Grab rule (disambiguation rule 2) ---
/**
 * @param {number} pressAirTime
 * @param {number} pressAngle
 * @param {number} heldTime
 */
export function isGrabTap(pressAirTime, pressAngle, heldTime) {
    return pressAirTime >= GRAB_MIN_AIR && Math.abs(pressAngle) < GRAB_MAX_ANGLE && heldTime <= GRAB_TAP;
}

// Visual envelope 0..1 of the grab pose from its remaining time. total: the
// pose's full duration (Flow V3 « saisie tendue » holds GRAB_POSE_STRETCH).
/**
 * @param {number} remaining
 * @param {number} [total]
 */
export function grabAmount(remaining, total = GRAB_POSE) {
    if (!(remaining > 0)) return 0;
    const elapsed = total - remaining;
    return Math.max(0, Math.min(1, elapsed / 0.08, remaining / 0.1));
}

// --- Thermal and wing rules ---
/**
 * @param {Pick<Thermal, 'x0' | 'x1' | 'top' | 'base'>} thermal
 * @param {number} x
 * @param {number} y
 * @param {number} [tolerance]
 */
export function thermalAt(thermal, x, y, tolerance = 0) {
    return x >= thermal.x0 - tolerance && x <= thermal.x1 + tolerance
        && y <= thermal.top + tolerance && y >= thermal.base - 2;
}

// 1 inside the column, fading linearly to 0 over its top THERMAL_FADE u.
/**
 * @param {Pick<Thermal, 'top'>} thermal
 * @param {number} y
 */
export function thermalLift(thermal, y) {
    return Math.max(0, Math.min(1, (thermal.top - y) / THERMAL_FADE));
}

/** @param {number} speed */
export function thermalTelegraph(speed) {
    return Math.max(THERMAL_TELEGRAPH_MIN, THERMAL_TELEGRAPH_TIME * speed);
}

// Vertical speed with the wing open for one step. inside: in a column's x span.
/**
 * @param {number} vy
 * @param {boolean} inside
 * @param {number} lift
 * @param {number} dt
 */
export function wingVertical(vy, inside, lift, dt) {
    if (inside) {
        const next = vy + (WING_LIFT * lift - GRAVITY) * dt;
        return next > WING_RISE_MAX ? Math.max(WING_RISE_MAX, vy - GRAVITY * dt) : next;
    }
    const next = vy - GRAVITY * WING_GRAVITY_SCALE * dt;
    return next < -WING_SINK_MAX ? Math.min(-WING_SINK_MAX, vy + WING_SINK_RECOVERY * dt) : next;
}

/**
 * @param {number} speed
 * @param {boolean} inside
 * @param {number} dt
 */
export function wingSpeed(speed, inside, dt) {
    return Math.max(Math.min(speed, SPEED_FLOOR), speed - (inside ? WING_DRAG_INSIDE : WING_DRAG_OUTSIDE) * dt);
}
