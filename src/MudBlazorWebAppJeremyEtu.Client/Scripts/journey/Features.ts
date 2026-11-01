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
//
// The placement itself lives in FeatureParts, FeaturePlain and FeatureFlow; the
// numbers in FeatureTuning and the line fitting in FeatureFit.
import { ACT_LENGTH } from './WorldSequence.ts';
import { EMPTY, createActContext } from './FeatureParts.ts';
import { buildFlowAct } from './FeatureFlow.ts';
import { buildPlainAct } from './FeaturePlain.ts';
import {
    CADENCE_MIN,
    CADENCE_NOTE,
    CADENCE_TIME,
    GRAB_MAX_ANGLE,
    GRAB_MIN_AIR,
    GRAB_POSE,
    GRAB_TAP,
    GRAVITY,
    NOTE_CONTOUR,
    RAIL_ALIGNMENT,
    RAIL_ENTRY_MARGIN,
    RAIL_EXIT_MARGIN,
    RAIL_FRICTION,
    RAIL_JOINT,
    RAIL_LATCH_TOLERANCE,
    RAIL_PLINTH_LEAD,
    RIDER_FOOT,
    SPEED_CAP,
    SPEED_FLOOR,
    THERMAL_FADE,
    THERMAL_TELEGRAPH_MIN,
    THERMAL_TELEGRAPH_TIME,
    WING_DRAG_INSIDE,
    WING_DRAG_OUTSIDE,
    WING_GRAVITY_SCALE,
    WING_LIFT,
    WING_RISE_MAX,
    WING_SINK_MAX,
    WING_SINK_RECOVERY,
} from './FeatureTuning.ts';
import type { ActFeatures, FeatureSource, Rail, SequenceSource, Thermal } from './FeatureTypes.ts';

export type {
    ActFeatures,
    FeatureFork,
    FeatureGap,
    FeatureLayout,
    FeatureRock,
    FeatureSource,
    Rail,
    RailFit,
    SequenceSource,
    Thermal,
} from './FeatureTypes.ts';
export {
    GRAVITY,
    SPEED_FLOOR,
    SPEED_CAP,
    RIDER_FOOT,
    RAIL_JOINT,
    RAIL_ENTRY_MARGIN,
    RAIL_FRICTION,
    RAIL_PLINTH_LEAD,
    RAIL_ENTRY_HEIGHT,
    GRAB_TAP,
    GRAB_POSE,
    GRAB_REWIND,
    GRAB_MAX,
    THERMAL_HEIGHT,
    THERMAL_EDGE,
    WING_RISE_MAX,
    WING_SINK_MAX,
    WING_UPRIGHT_RATE,
} from './FeatureTuning.ts';

const CACHE_SIZE = 64;
const caches = new WeakMap<object, ({ act: number; features: ActFeatures } | undefined)[]>();

function isSequenceSource(source: FeatureSource): source is SequenceSource {
    return Boolean('segmentAt' in source && source.segmentAt);
}

// Frozen { rails, thermals } for one act; bounded direct-mapped cache per level
// (or per sequence).
export function actFeatures(level: FeatureSource | null | undefined, actIndex: number): ActFeatures {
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

function buildAct(source: FeatureSource, globalAct: number): ActFeatures {
    // A plain level keeps the historical path: local act = act, terrain = level's.
    const level = isSequenceSource(source) ? source.levelOfAct(globalAct) : source;
    const act = isSequenceSource(source) ? source.localAct(globalAct) : globalAct;
    if (!(act >= 1)) return EMPTY;
    if (level.plan) return buildFlowAct(source, globalAct, level, act);
    return buildPlainAct(createActContext(source, level, globalAct, act));
}

// Rails overlapping [x0, x1] (their plinth lead-in included), written into `out`.
export function railsInRange(level: FeatureSource | null | undefined, x0: number, x1: number, out: Rail[] = []) {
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

export function thermalsInRange(level: FeatureSource | null | undefined, x0: number, x1: number, out: Thermal[] = []) {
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

// --- Rail rules ---
export function railY(rail: Pick<Rail, 'y0' | 'slope' | 'x0'>, x: number) {
    return rail.y0 + rail.slope * (x - rail.x0);
}

// Descending swept contact from above: the previous step's feet were over the
// rail top and this step is at most RAIL_LATCH_TOLERANCE above it. Misaligned
// riders (> RAIL_ALIGNMENT) pass through and resolve on the ground as usual.
export function railLatch(
    rail: Pick<Rail, 'y0' | 'slope' | 'x0' | 'x1'>,
    previousX: number,
    previousY: number,
    x: number,
    y: number,
    vy: number,
    alignment: number
) {
    if (!(vy < 0) || alignment > RAIL_ALIGNMENT) return false;
    if (x < rail.x0 + RAIL_ENTRY_MARGIN || x > rail.x1 - RAIL_EXIT_MARGIN) return false;
    return previousY >= railY(rail, previousX) + RIDER_FOOT && y <= railY(rail, x) + RIDER_FOOT + RAIL_LATCH_TOLERANCE;
}

export function railTravelSpeed(speed: number, slope: number, dt: number, cap = SPEED_CAP) {
    const next = speed + (-slope * 11 - RAIL_FRICTION) * dt;
    return Math.max(Math.min(speed, SPEED_FLOOR), Math.min(Math.max(speed, cap), next));
}

export function railHopVelocity(charge: number, speed: number) {
    return 7.8 + 4.2 * charge + Math.min(2, 0.07 * speed);
}

export function railExitVelocity(rail: Pick<Rail, 'slope'>, speed: number) {
    return Math.max(2, 0.14 * speed) + rail.slope * speed;
}

export function cadenceWindow(speed: number) {
    return Math.max(CADENCE_MIN, CADENCE_TIME * speed);
}

export function inCadenceWindow(rail: Pick<Rail, 'x1'>, x: number, speed: number) {
    return rail.x1 - x <= cadenceWindow(speed);
}

// 0 before the first joint, then 1..rail.joints.
export function jointIndex(rail: Pick<Rail, 'joints' | 'x0'>, x: number) {
    return Math.max(0, Math.min(rail.joints, Math.floor((x - rail.x0) / RAIL_JOINT)));
}

// Scale degree (0 = tonic .. 7 = octave) of a joint; the last joint always asks
// the dominant so the cadence can answer.
export function jointNote(rail: Pick<Rail, 'joints' | 'phase'>, index: number) {
    if (index >= rail.joints) return CADENCE_NOTE;
    return NOTE_CONTOUR[(Math.max(1, index) - 1 + rail.phase) % NOTE_CONTOUR.length];
}

// --- Grab rule (disambiguation rule 2) ---
export function isGrabTap(pressAirTime: number, pressAngle: number, heldTime: number) {
    return pressAirTime >= GRAB_MIN_AIR && Math.abs(pressAngle) < GRAB_MAX_ANGLE && heldTime <= GRAB_TAP;
}

// Visual envelope 0..1 of the grab pose from its remaining time. total: the
// pose's full duration (Flow V3 « saisie tendue » holds GRAB_POSE_STRETCH).
export function grabAmount(remaining: number, total = GRAB_POSE) {
    if (!(remaining > 0)) return 0;
    const elapsed = total - remaining;
    return Math.max(0, Math.min(1, elapsed / 0.08, remaining / 0.1));
}

// --- Thermal and wing rules ---
export function thermalAt(thermal: Pick<Thermal, 'x0' | 'x1' | 'top' | 'base'>, x: number, y: number, tolerance = 0) {
    return (
        x >= thermal.x0 - tolerance &&
        x <= thermal.x1 + tolerance &&
        y <= thermal.top + tolerance &&
        y >= thermal.base - 2
    );
}

// 1 inside the column, fading linearly to 0 over its top THERMAL_FADE u.
export function thermalLift(thermal: Pick<Thermal, 'top'>, y: number) {
    return Math.max(0, Math.min(1, (thermal.top - y) / THERMAL_FADE));
}

export function thermalTelegraph(speed: number) {
    return Math.max(THERMAL_TELEGRAPH_MIN, THERMAL_TELEGRAPH_TIME * speed);
}

// Vertical speed with the wing open for one step. inside: in a column's x span.
export function wingVertical(vy: number, inside: boolean, lift: number, dt: number) {
    if (inside) {
        const next = vy + (WING_LIFT * lift - GRAVITY) * dt;
        return next > WING_RISE_MAX ? Math.max(WING_RISE_MAX, vy - GRAVITY * dt) : next;
    }
    const next = vy - GRAVITY * WING_GRAVITY_SCALE * dt;
    return next < -WING_SINK_MAX ? Math.min(-WING_SINK_MAX, vy + WING_SINK_RECOVERY * dt) : next;
}

export function wingSpeed(speed: number, inside: boolean, dt: number) {
    return Math.max(Math.min(speed, SPEED_FLOOR), speed - (inside ? WING_DRAG_INSIDE : WING_DRAG_OUTSIDE) * dt);
}
