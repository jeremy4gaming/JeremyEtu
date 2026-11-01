// Gameplay geometry is independent of Three.js and the render loop so the same
// profile drives collisions, chunk meshes, and deterministic playtests.
import {
    ACT_LENGTH,
    SKYWAY_RAMP,
    journeyRelief,
    biomeKind,
    hash,
    legacyLayout,
    travelProfile,
    nextTravelSpeed,
    launchVelocity,
    launchSpeed,
    launchAheadSlope,
    airGravity,
    FACE_LOOKBACK,
} from './WorldSequence.ts';
import type {
    TravelProfile,
    Fork,
    DeckGap,
    Layout,
    TerrainPhrase,
    Chasm,
    Obstacle,
    Relic as WorldRelic,
} from './WorldSequence.ts';

export interface TerrainPoint {
    x: number;
    y: number;
}
// [x, y, slope] triples committed by a phrase.
export type Knots = number[][];
export type ChasmGap = Chasm & { width: number; reach: number; release: number; clearSpeed: number; start: number };
export type Rock = Obstacle;
export type Relic = Omit<WorldRelic, 'route'> & { route: string | null };
export interface Crest {
    x: number;
    y: number;
    a: number;
}
export interface ActRecord {
    act: number;
    layout: Layout;
    knots: Float64Array | null;
    count: number;
}
export interface TerrainPlan {
    seed: number;
    mode: string;
    kind: string;
    actPlan: (act: number) => Layout;
    height: (x: number) => number;
    difficulty: (act: number) => number;
    knots: (act: number) => Float64Array | null;
}
export interface Level {
    id: string;
    length: number;
    terrain: TerrainPoint[];
    difficulty?: number;
    base?: Level;
    seed?: number;
    mode?: string;
    plan?: TerrainPlan;
    segmentAt?: unknown;
    terrainHeight?: (x: number) => number;
}
export interface TerrainStyle {
    amp: number;
    maxSlope: number;
    wave: readonly number[];
    drift: number;
    arch: number;
    w: Readonly<Record<string, number>>;
}
export type HeightFn = (x: number) => number;
export interface HeightSequence {
    segmentAt: unknown;
    terrainHeight: HeightFn;
}
export interface Launch {
    x: number;
    y: number;
    vx: number;
    vy: number;
}
export interface HolderRun {
    x: number;
    v: number;
    charge: number;
}
export interface RockSpot {
    kind: 'rock' | 'pillar';
    x: number;
}
export type RelicSpot =
    | { kind: 'crest' | 'ground'; x: number }
    | { kind: 'arc'; from: number; lip: number }
    | { kind: 'gap'; gap: ChasmGap; launch: Launch };

function smoothHeight(points: TerrainPoint[] | null | undefined, x: number): number {
    if (!points?.length) return 0;
    if (x <= points[0].x) return points[0].y;
    for (let index = 1; index < points.length; index++) {
        const previous = points[index - 1];
        const next = points[index];
        if (x <= next.x) {
            const t = (x - previous.x) / (next.x - previous.x);
            const eased = t * t * (3 - 2 * t);
            return previous.y + (next.y - previous.y) * eased;
        }
    }
    return (points.at(-1) as TerrainPoint).y;
}

// `level` may also be a Sequence (Sequence.js, duck-typed on segmentAt): its
// blended terrain is returned. A seeded level (seededLevel below) evaluates its
// generated plan. Plain levels take the historical looping path unchanged.
export function terrainHeight(source: Level | HeightSequence | null | undefined, x: number): number {
    if (!source) return 0;
    if (source.segmentAt) return (source.terrainHeight as HeightFn)(x);
    const level = source as Level;
    if (level.plan) return level.plan.height(x);
    const { terrain, length } = level;
    if (x < 0) return terrain[0].y;
    const local = x % length;
    const blendStart = Math.min((terrain.at(-1) as TerrainPoint).x - 8, length - 8);
    if (local <= blendStart) return smoothHeight(terrain, local) + journeyRelief(level.id, x);
    const t = (local - blendStart) / (length - blendStart);
    const eased = t * t * (3 - 2 * t);
    return smoothHeight(terrain, blendStart) * (1 - eased) + terrain[0].y * eased + journeyRelief(level.id, x);
}

export function terrainSlope(level: Level | null | undefined, x: number) {
    return (terrainHeight(level, x + 0.25) - terrainHeight(level, x - 0.25)) * 2;
}

// ===========================================================================
// Horizons 3.0 « Flow » V2 (WorldGenerationAgent): seeded procedural terrain.
//
// seededLevel(level, seed, mode) returns a frozen copy of an authored level
// with a `plan`. Act 0 stays the authored JSON profile (the intro and the
// title preview; its lap seam is made C1). Every later act is generated from
// (seed, act index, biome, mode) only — order-independent, cached — as a chain
// of cubic Hermite knots (x, y, slope): C1 by construction, O(log knots) per
// query. Acts meet at a knot (seeded baseline height, slope 0; act 1 starts on
// the intro's own height and slope at x = 240), so act, chunk and Voyage
// seams are continuous with continuous slope.
//
// Phrase library (designed for the V1 pump: hold in the dips, release at crests):
//   roll     1–4 pump hills (rhythm), short steep up-face (40 %), long down-face;
//            relic on a crest, rocks just past crests ('rhythm' = gentle, under a fork)
//   kicker   dip, steep up-face to a lip (slope ≤ .95·max), crest, long landing face
//   descent  long speed build (a mid knot keeps the grade even)
//   step     terrace, drop, run-out (ruins/canyon terraces; cairns mark generated edges)
//   table    up-face, flat top, down-face (jump the top, land on the face)
//   recover  flat zone, always ≥ 3 % downhill (never a flat that pins a slow rider)
//   chasm    Libre only: dip, kick to a lip, sheer void (pit 7 u), far lip crest,
//            down-face run-out. Width = min(target(difficulty), 75 % of what the
//            guaranteed line clears): a rider holding from the travel floor through
//            the approach (worst headwind) and releasing .5 u before the lip clears
//            the far lip by ≥ .35 u, 1.2 u past it (holderRun / holderLaunch).
//   launch   every act ends with a last dip and one short steep climb that crests
//            on the act seam (the next act starts downhill from that crest).
// Steering: each act runs downhill from its baseline to a seeded low point
// (Libre 4.5–8 u below, Zen / Voyage 5.5–6.5) by act-local 206, then the launch
// climbs back to the next baseline (bounded, ±~4 u: shadows and parallax stay
// valid). A cone around that line keeps every phrase end reachable. Biomes keep
// their character through amplitude, max slope, wavelength and phrase weights
// (TERRAIN_STYLES): canyon steep with steps, oasis gentle and rolling, ruins terraced.
//
// Forks: position (act-local start 56–92, length 84–136, end ≤ 184, Voyage ≤ 174;
// Libre forks drift earlier and shorter with difficulty, leaving room for chasms),
// arch and skew vary per act; Libre skips about one act in five (never two in a
// row, never before act 2). The lower route under the deck is gentle rhythm; the
// upper deck gets 1–2 gaps in Libre from difficulty .2 (fall = the lower line).
// Hazards: Libre full (chasms, rocks, pillars from act 2), Voyage gentle (at
// most one small rock per act, no chasm, no deck gap), Zen none.
// Difficulty: Libre calm for the first 400 m, then linear to expert over 4.8 km,
// plateau at 1 (variety continues: every roll stays seeded). Level `difficulty`
// adds a start offset ((d − 1) · .07, ≤ .3). Voyage .12 + .06/act (≤ .4), Zen .1.
// ===========================================================================
const TERRAIN_MODES = Object.freeze(['libre', 'voyage', 'zen']);
const CALM_DISTANCE = 400;
const RAMP_DISTANCE = 4800;
const PIT_DEPTH = 7;
export const GAP_CLEAR_MARGIN = 0.35; // u of feet above the far lip ...
export const GAP_LAND_MARGIN = 1.2; // ... this far past it, on the guaranteed line
export const GAP_SAFETY = 0.75; // gap width ≤ this share of the guaranteed reach
export const GAP_MIN = 3;
export const GAP_MAX = 14;
const HOLD_WIND = 0.22; // worst headwind in the guarantee (= Simulation.WIND_HEAD_MAX)
export const RELEASE_EARLY = 0.5; // u before the lip where the guaranteed line releases
export const ROCK_MAX_SLOPE = 0.45;
const RIDER_FOOT = 0.45;
const SIM_DT = 1 / 120;
const INTRO_SLOPE_H = 1e-4;
const EMPTY = Object.freeze([] as never[]);

// amp: relief scale; maxSlope at difficulty .6 (× .85–1.1); wave: pump hill
// wavelength range (u); drift: baseline wander; arch: deck arch; w: phrase weights.
const TERRAIN_STYLES: Readonly<Record<string, Readonly<TerrainStyle>>> = Object.freeze({
    desert: Object.freeze({
        amp: 1,
        maxSlope: 0.8,
        wave: Object.freeze([19, 27]),
        drift: 1,
        arch: 4,
        w: Object.freeze({ roll: 3, kicker: 1.6, descent: 1.3, step: 0.6, table: 1, recover: 1 }),
    }),
    canyon: Object.freeze({
        amp: 1.25,
        maxSlope: 0.95,
        wave: Object.freeze([18, 26]),
        drift: 1.3,
        arch: 5,
        w: Object.freeze({ roll: 1.6, kicker: 2, descent: 1.6, step: 1.6, table: 0.8, recover: 0.8 }),
    }),
    oasis: Object.freeze({
        amp: 0.8,
        maxSlope: 0.65,
        wave: Object.freeze([22, 32]),
        drift: 0.8,
        arch: 4,
        w: Object.freeze({ roll: 3.4, kicker: 1, descent: 1, step: 0.3, table: 1.2, recover: 1.4 }),
    }),
    ruins: Object.freeze({
        amp: 0.95,
        maxSlope: 0.85,
        wave: Object.freeze([19, 26]),
        drift: 1,
        arch: 4,
        w: Object.freeze({ roll: 1.4, kicker: 1.2, descent: 0.8, step: 2.2, table: 1.6, recover: 1.2 }),
    }),
});

// Authored level + seed + mode → frozen seeded level (same fields, plus base,
// seed, mode, plan). Re-seeding a seeded level starts from its base.
export function seededLevel(level: Level | null | undefined, seed = 0, mode = 'libre') {
    const base = level?.base ?? level;
    if (!base?.terrain) return base;
    const run = (TERRAIN_MODES as readonly string[]).includes(mode) ? mode : 'libre';
    const value = seed >>> 0;
    return Object.freeze({ ...base, base, seed: value, mode: run, plan: createPlan(base, value, run) });
}

// Authored profile of act 0 (seeded levels): the historical lap loop with its
// seam blend made C1 (the outgoing profile keeps moving under the blend).
function introHeight(level: Level, x: number) {
    const { terrain, length } = level;
    if (x < 0) return terrain[0].y;
    const local = x % length;
    const blendStart = Math.min((terrain.at(-1) as TerrainPoint).x - 8, length - 8);
    const own = smoothHeight(terrain, local);
    if (local <= blendStart) return own + journeyRelief(level.id, x);
    const t = (local - blendStart) / (length - blendStart);
    const eased = t * t * (3 - 2 * t);
    return own * (1 - eased) + terrain[0].y * eased + journeyRelief(level.id, x);
}

// Cubic Hermite over flat [x, y, m] triples (typed or plain array), x increasing.
function evalKnots(knots: ArrayLike<number>, count: number, x: number) {
    if (x <= knots[0]) return knots[1];
    let lo = 0,
        hi = count - 1;
    if (x >= knots[3 * hi]) return knots[3 * hi + 1];
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (knots[3 * mid] <= x) lo = mid;
        else hi = mid;
    }
    const i = 3 * lo;
    const x0 = knots[i],
        h = knots[i + 3] - x0,
        t = (x - x0) / h,
        t2 = t * t,
        t3 = t2 * t;
    return (
        (2 * t3 - 3 * t2 + 1) * knots[i + 1] +
        (t3 - 2 * t2 + t) * h * knots[i + 2] +
        (3 * t2 - 2 * t3) * knots[i + 4] +
        (t3 - t2) * h * knots[i + 5]
    );
}

function slopeOf(heightAt: HeightFn, x: number) {
    return (heightAt(x + 0.25) - heightAt(x - 0.25)) * 2;
}

// The guaranteed line (build time and tests): a rider holding from `x0` at the
// travel floor, under the worst headwind, to `xRelease` — the same order of
// operations as Simulation.step (slope at x, speed, then x). Speed dynamics are
// monotone in the initial speed, so any holder arriving faster does better.
function holderRun(heightAt: HeightFn, x0: number, xRelease: number, profile: TravelProfile): HolderRun {
    let x = x0,
        v = profile.floor,
        held = 0;
    for (let guard = 0; x < xRelease && guard < 20000; guard++) {
        v = nextTravelSpeed(v, slopeOf(heightAt, x), true, SIM_DT, true, profile);
        v = Math.max(Math.min(v, profile.floor), v - HOLD_WIND * SIM_DT);
        x += v * SIM_DT;
        held += SIM_DT;
    }
    return { x, v, charge: Math.min(1, held * 1.8) };
}

// Release of a holder (Simulation.jump without the perfect bonus: conservative).
// Like Simulation.launchSlope, slopes past `voidFrom` (a chasm's lip) read level.
function holderLaunch(heightAt: HeightFn, run: HolderRun, profile: TravelProfile, voidFrom = Infinity): Launch {
    const slopeAt = (at: number) => (at > voidFrom ? 0 : slopeOf(heightAt, at));
    const { x, v, charge } = run;
    const slope = slopeAt(x);
    const vx = launchSpeed(v, charge, profile.cap);
    const ahead = launchAheadSlope(slopeAt, x, vx);
    const back = v * FACE_LOOKBACK;
    const face = Math.max(0, slope, slopeAt(x - back * 0.5), slopeAt(x - back));
    return { x, y: heightAt(x) + RIDER_FOOT, vx, vy: launchVelocity(v, slope, charge, ahead, face, false) };
}

// Airborne arc (Simulation's order: speed, x, gravity, y). Calls visit(x, y, vy)
// each step until it returns true or 1200 steps; returns the last { x, y, vy }.
function flyArc(launch: Launch, profile: TravelProfile, visit: (x: number, y: number, vy: number) => boolean) {
    let x = launch.x,
        y = launch.y,
        vy = launch.vy,
        v = launch.vx;
    for (let guard = 0; guard < 1200; guard++) {
        v = nextTravelSpeed(v, 0, false, SIM_DT, false, profile);
        x += v * SIM_DT;
        vy -= airGravity(v) * SIM_DT;
        y += vy * SIM_DT;
        if (visit(x, y, vy)) break;
    }
    return { x, y, vy };
}

function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const round2 = (value: number) => Math.round(value * 100) / 100;
const freezeList = <T>(list: T[]): readonly T[] => (list.length ? Object.freeze(list) : EMPTY);
const NO_FORK = 0.2;
const LAUNCH_LENGTH = 34;
const FORK_APPROACH = 34; // u of gentle ground before a fork (guides, camera look-ahead)   // u: the final dip + climb of every generated act
const ROLL_UP_SHARE = 0.4;
const RECOVER_GRADE = 0.03; // recover zones descend at least this (slope gravity > friction)   // share of a pump hill's wavelength on its up-face

function createPlan(base: Level, seed: number, mode: string): TerrainPlan {
    const kind = biomeKind(base.id);
    const style = TERRAIN_STYLES[kind] ?? TERRAIN_STYLES.desert;
    const profile = travelProfile(mode);
    const zen = mode === 'zen',
        libre = mode === 'libre',
        voyage = mode === 'voyage';
    const offset = clamp(((base.difficulty ?? 1) - 1) * 0.07, 0, 0.3);
    const phaseA = hash(7, seed) * Math.PI * 2,
        phaseB = hash(11, seed) * Math.PI * 2;
    const introEnd = introHeight(base, ACT_LENGTH);
    const introSlope =
        (introHeight(base, ACT_LENGTH + INTRO_SLOPE_H) - introHeight(base, ACT_LENGTH - INTRO_SLOPE_H)) /
        (2 * INTRO_SLOPE_H);
    const records: (ActRecord | undefined)[] = new Array(64);

    function difficulty(act: number) {
        if (zen) return 0.1;
        if (voyage) return Math.min(0.4, 0.12 + 0.06 * act + offset * 0.5);
        const middle = (act + 0.5) * ACT_LENGTH;
        if (middle < CALM_DISTANCE) return offset * 0.5;
        return offset + (1 - offset) * Math.min(1, (middle - CALM_DISTANCE) / RAMP_DISTANCE);
    }
    function tierOf(act: number, d: number) {
        if (zen || (act + 0.5) * ACT_LENGTH < CALM_DISTANCE) return 0;
        return 1 + Math.min(3, Math.floor(d * 4));
    }
    function baseline(act: number) {
        if (act <= 1) return introEnd;
        return (
            base.terrain[0].y +
            style.drift *
                (libre ? 1 : 0.6) *
                (1.5 * Math.sin(act * 0.83 + phaseA) +
                    1.1 * Math.sin(act * 0.37 + phaseB) +
                    0.8 * (hash(act, seed ^ 0x5bd1) - 0.5))
        );
    }
    const forkRoll = (act: number) => hash(act, seed ^ 0x2f0f);
    function hasFork(act: number) {
        if (!libre || act < 2) return true;
        return !(forkRoll(act) < NO_FORK) || (act - 1 >= 2 && forkRoll(act - 1) < NO_FORK);
    }

    function record(act: number): ActRecord {
        const slot = act & 63;
        const hit = records[slot];
        if (hit !== undefined && hit.act === act) return hit;
        const built: ActRecord =
            act === 0 ? { act, layout: legacyLayout(base, 0, difficulty(0)), knots: null, count: 0 } : buildAct(act);
        records[slot] = built;
        return built;
    }

    function buildAct(act: number): ActRecord {
        const A = act * ACT_LENGTH,
            E = A + ACT_LENGTH;
        const random = rng((hash(act, seed ^ 0x3c6ef372) * 4294967296) >>> 0);
        const d = difficulty(act),
            tier = tierOf(act, d);
        const amp = style.amp * (zen ? 0.7 : 0.8 + 0.45 * d);
        const maxSlope = zen ? 0.65 : Math.min(1.05, style.maxSlope * (0.85 + 0.25 * d));
        const knotList: number[] = [];
        const push = (x: number, y: number, m: number) => {
            knotList.push(x, y, m);
        };
        const y0 = baseline(act),
            yEnd = baseline(act + 1);
        // Steering: the act runs downhill (a passive rider keeps some speed,
        // a pumping one builds it) to `low` at RUN_END, then one launch climb
        // brings it back to the next baseline, cresting on the act seam.
        const runEnd = E - LAUNCH_LENGTH;
        const low = Math.min(y0, yEnd) - (libre ? 4.5 + (1 + 2.5 * d) * random() : 5.5 + random());
        const line = (p: number) => (p >= runEnd ? low : y0 + ((low - y0) * (p - A)) / (runEnd - A));
        const m0 = act === 1 ? introSlope : 0;
        push(A, y0, m0);
        // Entry: over the seam's crest and gently down (never a flat that pins a slow rider).
        let x = A + 12,
            y = y0 + clamp(m0 * 4.8, -2, 2) - 0.6;
        push(x, y, 0);
        const phrases: TerrainPhrase[] = [];
        const gaps: ChasmGap[] = [];
        const lands: [number, number][] = [];
        const rockSpots: RockSpot[] = [];
        const relicSpots: RelicSpot[] = [];

        // --- fork ---
        let fork: Fork | null = null;
        if (hasFork(act)) {
            const maxEnd = voyage ? 174 : 184;
            // Libre forks drift earlier and shorter with difficulty: room for chasms after them.
            const squeeze = libre ? 1 - 0.6 * d : 1;
            const startLocal = Math.round(56 + random() * Math.min(36, maxEnd - 84 - 56) * squeeze);
            const longest = Math.min(136, maxEnd - startLocal);
            const endLocal = Math.round(startLocal + 84 + random() * Math.max(0, longest - 84) * squeeze);
            const archScale = 0.85 + random() * 0.3,
                skew = zen ? 1 : 0.78 + random() * 0.22;
            const start = A + startLocal,
                end = A + endLocal;
            const deckGaps: DeckGap[] = [];
            if (libre && d >= 0.2) {
                const from = start + SKYWAY_RAMP + 8,
                    to = end - SKYWAY_RAMP - 8;
                const count = Math.min(d >= 0.6 ? 2 : 1, Math.floor((to - from) / 22));
                const part = (to - from) / Math.max(1, count);
                for (let i = 0; i < count; i++) {
                    const width = 3.2 + 4 * d * (0.7 + 0.3 * random());
                    const center = from + part * (i + 0.5) + (random() - 0.5) * (part - width - 8) * 0.5;
                    deckGaps.push(Object.freeze({ x0: round2(center - width / 2), x1: round2(center + width / 2) }));
                }
            }
            fork = Object.freeze({
                act,
                start,
                end,
                ramp: SKYWAY_RAMP,
                arch: style.arch * archScale,
                skew,
                gaps: freezeList(deckGaps),
            });
        }

        // --- phrase candidates (arrays of [x, y, m]; committed by commit()) ---
        const cone = (px: number, py: number) => Math.abs(py - line(px)) <= 1.5 + 0.035 * Math.max(0, runEnd - px);
        function commit(list: Knots, phrase: { type: string; [key: string]: unknown }, extra?: () => unknown) {
            const last = list[list.length - 1];
            if (!cone(last[0], last[1])) return false;
            for (const knot of list) push(knot[0], knot[1], knot[2]);
            phrases.push({ ...phrase, x0: round2(x), x1: round2(last[0]) });
            x = last[0];
            y = last[1];
            extra?.();
            return true;
        }
        function roll(room: number, gentle?: boolean) {
            let lambda = lerp(style.wave[0], style.wave[1], random()) * (gentle ? 1.12 : 1) * (1 + 0.15 * d);
            let n = Math.min(2 + Math.floor(random() * 3), Math.floor(room / lambda));
            if (n < 1) {
                if (room < 16) return false;
                lambda = room;
                n = 1;
            }
            // Short, steep up-faces and long down-faces: the same pump energy per
            // hump, but a slow (passive) rider spends little time pinned climbing.
            const up = ROLL_UP_SHARE;
            const a = Math.min(
                amp * (2.4 + random() * 2.2) * (gentle ? (libre ? 0.6 : 0.45) : 1),
                (maxSlope * up * lambda) / 1.55
            );
            const drift = clamp(
                (line(x + n * lambda) - y) / n,
                Math.max(-1.3 * amp, a - (maxSlope * (1 - up) * lambda) / 1.55),
                0.5 * amp
            );
            const list: Knots = [];
            const crests: Crest[] = [];
            let trough = y;
            for (let i = 0; i < n; i++) {
                const crestX = x + lambda * (i + up + (random() - 0.5) * 0.06);
                list.push([crestX, trough + a, 0]);
                crests.push(Object.freeze({ x: round2(crestX), y: trough + a, a }));
                trough += drift;
                list.push([x + lambda * (i + 1), trough, 0]);
            }
            const phrase = { type: gentle ? 'rhythm' : 'roll', crests: Object.freeze(crests) };
            return commit(list, phrase, () => {
                for (const crest of crests) {
                    if (crest.a >= 0.9 * style.amp) rockSpots.push({ x: crest.x + 2.2 + random(), kind: 'rock' });
                }
                relicSpots.push({ kind: 'crest', x: crests[Math.min(1, crests.length - 1)].x });
            });
        }
        function kicker(room: number) {
            const L1 = 14 + 8 * random();
            const D = Math.min(amp * (1.5 + 2.5 * random()), (maxSlope * L1) / 1.6);
            const h = amp * (1.8 + 1.4 * random()) * (0.85 + 0.3 * d);
            const L2 = Math.max(6, (1.6 * h) / maxSlope);
            const lipSlope = Math.min(0.95 * maxSlope, (1.4 * h) / L2);
            const want = line(x + L1 + L2 + 30) - y;
            const D2 = clamp(-D + h + lipSlope - want, 0.6 * h, h + 5 * amp);
            const L3 = clamp((2.2 * D2) / maxSlope, 24, 46);
            if (L1 + L2 + 2 + L3 > room) return false;
            const lip = x + L1 + L2,
                lipY = y - D + h;
            const list: Knots = [
                [x + L1, y - D, 0],
                [lip, lipY, lipSlope],
                [lip + 2, lipY + lipSlope, 0],
                [lip + 2 + L3, lipY + lipSlope - D2, 0],
            ];
            const phrase = { type: 'kicker', lip: round2(lip), crest: round2(lip + 2), land: round2(lip + 2 + L3 + 6) };
            const from = x;
            return commit(list, phrase, () => {
                lands.push([lip, lip + 2 + L3 + 6]);
                relicSpots.push({ kind: 'arc', from, lip });
            });
        }
        function descent(room: number) {
            let D = clamp(-(line(x + 56) - y) + 2 * amp, 3 * amp, 9 * amp);
            let L = clamp(D / 0.24, 40, 72);
            if (L > room) {
                if (room < 36) return false;
                L = room;
                D = Math.min(D, 0.24 * L);
            }
            const list: Knots = [
                [x + L / 2, y - D / 2, (-1.25 * D) / L],
                [x + L, y - D, 0],
            ];
            const from = x;
            return commit(list, { type: 'descent' }, () => {
                rockSpots.push({ x: from + L * 0.5, kind: 'rock' });
                relicSpots.push({ kind: 'ground', x: from + L / 3 }, { kind: 'ground', x: from + (2 * L) / 3 });
            });
        }
        function step(room: number) {
            const L1 = 8 + 8 * random(),
                L2 = 8 + 6 * random();
            const want = line(x + 30) - y;
            const drop = clamp(-want - 0.04 * (L1 + L2), amp, 3.4 * amp);
            const w = Math.max(4, (1.55 * drop) / (0.9 * maxSlope));
            if (L1 + w + L2 > room) return false;
            const top = y - 0.04 * L1,
                valleyY = top - drop;
            const list: Knots = [
                [x + L1, top, 0],
                [x + L1 + w, valleyY, 0],
                [x + L1 + w + L2, valleyY - 0.04 * L2, 0],
            ];
            const edge = x + L1;
            return commit(list, { type: 'step', edge: round2(edge), land: round2(edge + w + L2 + 2) }, () =>
                lands.push([edge, edge + w + L2 + 2])
            );
        }
        function table(room: number) {
            const h = amp * (1.4 + 1.4 * random());
            const Lu = Math.max(7, (1.55 * h) / (0.85 * maxSlope));
            const T = 8 + 10 * random();
            const want = line(x + Lu + T + 14) - y;
            const e = clamp(-want - 0.03 * T, -0.4 * h, 3 * amp);
            const Ld = Math.max(8, (1.55 * (h + e)) / (0.8 * maxSlope));
            if (Lu + T + Ld > room) return false;
            const lip = x + Lu,
                from = x;
            const list: Knots = [
                [lip, y + h, 0],
                [lip + T, y + h - 0.03 * T, 0],
                [lip + T + Ld, y - 0.03 * T - e, 0],
            ];
            return commit(list, { type: 'table', lip: round2(lip), land: round2(lip + T + Ld + 6) }, () => {
                lands.push([lip, lip + T + Ld + 6]);
                relicSpots.push({ kind: 'arc', from, lip });
            });
        }
        function recover(room: number) {
            const L = Math.min(room, 10 + 12 * random());
            // Recover zones stay slightly downhill (≥ friction); the launch does the climbing.
            const s = clamp((line(x + L) - y) / L, -0.12, -RECOVER_GRADE);
            const from = x;
            push(x + L, y + s * L, 0);
            phrases.push({ type: 'recover', x0: round2(x), x1: round2(x + L) });
            x += L;
            y += s * L;
            if (L >= 14) rockSpots.push({ x: from + L / 2, kind: libre && d >= 0.3 ? 'pillar' : 'rock' });
            return true;
        }
        function chasm(room: number) {
            const L1 = 13 + 6 * random();
            const h = amp * (1.4 + random());
            // The dip is about the kick: the lip sits near the phrase's start height.
            const D = Math.min(h * (0.9 + 0.4 * random()), (maxSlope * L1) / 1.6);
            const L2 = Math.max(6, (1.6 * h) / maxSlope);
            const lipSlope = clamp((1.4 * h) / L2, 0.3, Math.min(0.6, 0.95 * maxSlope));
            const lipDrop = 0.4 + 0.8 * random();
            const bottomX = x + L1,
                bottomY = y - D,
                g0 = round2(bottomX + L2),
                lipY = bottomY + h,
                farY = lipY - lipDrop;
            // Guaranteed line over the final approach (knots after g0 never change it).
            const temp = [...knotList, bottomX, bottomY, 0, g0, lipY, lipSlope];
            const count = temp.length / 3;
            const heightAt = (at: number) => evalKnots(temp, count, at);
            const run = holderRun(heightAt, x, g0 - RELEASE_EARLY, profile);
            const launch = holderLaunch(heightAt, run, profile, g0);
            const threshold = farY + RIDER_FOOT + GAP_CLEAR_MARGIN;
            const end = flyArc(launch, profile, (ax, ay, avy) => avy < 0 && ay < threshold);
            const reach = end.x - g0 - GAP_LAND_MARGIN;
            const target = (3.5 + 9 * d) * (0.8 + 0.4 * random());
            const g1 = Math.floor((g0 + Math.min(target, GAP_SAFETY * reach, GAP_MAX)) * 100) / 100;
            const width = g1 - g0;
            if (!(width >= GAP_MIN)) return false;
            const D2 = clamp(-(line(g1 + 20) - farY), 0.4 * amp, 4 * amp);
            const L3 = clamp((2.2 * D2) / maxSlope, 12, 22);
            if (L1 + L2 + width + L3 > room) return false;
            // Sheer walls just inside both lips: the edges read, the pit is deep.
            const list: Knots = [
                [bottomX, bottomY, 0],
                [g0, lipY, lipSlope],
                [g0 + 0.35, lipY - 1.1, -3.5],
                [g0 + width / 2, lipY - PIT_DEPTH, 0],
                [g1 - 0.35, farY - 1.1, 3.5],
                [g1, farY, 0],
                [g1 + L3, farY - D2, 0],
            ];
            const gap = Object.freeze({
                id: act * 16 + 12 + gaps.length,
                x0: g0,
                x1: g1,
                lipY0: lipY,
                lipY1: farY,
                depth: PIT_DEPTH,
                width,
                reach,
                release: run.x,
                clearSpeed: run.v,
                start: x,
            });
            const phrase = { type: 'chasm', lip: round2(g0), land: round2(g1 + L3 + 8) };
            return commit(list, phrase, () => {
                gaps.push(gap);
                lands.push([gap.x0 - 40, gap.x1 + 30]);
                relicSpots.push({ kind: 'gap', gap, launch });
            });
        }

        const pick = (weights: Readonly<Record<string, number>>) => {
            let total = 0;
            for (const key in weights) total += weights[key];
            let remaining = random() * total;
            for (const key in weights) {
                remaining -= weights[key];
                if (remaining <= 0) return key;
            }
            return 'recover';
        };
        const builders: Record<string, (room: number, gentle?: boolean) => boolean> = {
            roll,
            kicker,
            descent,
            step,
            table,
            recover,
        };
        const maxGaps = libre && act >= 2 ? (d < 0.45 ? 1 : 2) : 0;
        let lastGapEnd = -Infinity;
        function fill(end: number, region: string) {
            for (let guard = 0; guard < 40 && end - x >= 10; guard++) {
                const room = end - x;
                if (region === 'fork') {
                    // The lower line: gentle rhythm and speed, never a chasm.
                    if (!(random() < 0.8 && roll(room, true)) && !(random() < 0.5 && descent(room))) recover(room);
                    continue;
                }
                if (gaps.length < maxGaps && x >= A + 24 && x - lastGapEnd >= 40 && random() < 0.25 + 0.6 * d) {
                    if (chasm(room)) {
                        lastGapEnd = x;
                        continue;
                    }
                }
                const above = y - line(x),
                    w = style.w;
                const type = pick({
                    roll: w.roll,
                    kicker: w.kicker * (0.6 + 1.2 * d) * (zen ? 0.5 : 1),
                    descent: w.descent * (above > -1.5 ? 1.3 : 0.25),
                    step: w.step * (0.5 + d) * (above > -2 ? 1 : 0.2) * (zen ? 0.3 : 1),
                    table: w.table * (0.7 + d),
                    recover: w.recover * (1.4 - 0.8 * d),
                });
                if (!builders[type](room, false) && !roll(room, false)) recover(room);
            }
        }
        if (fork) {
            fill(fork.start - FORK_APPROACH, 'free');
            fill(fork.end + 6, 'fork');
        }
        fill(runEnd, 'free');
        // The launch: a last dip, then one short steep climb to the next act's
        // crest (a slow rider is pinned for at most ~2 s; a fast one flies).
        const rise = yEnd - y;
        const climb = clamp((1.55 * Math.abs(rise)) / (0.8 * maxSlope), 10, E - x - 8);
        const dip = Math.min(1.5 * style.amp, 0.15 * (E - climb - x));
        phrases.push({ type: 'launch', x0: round2(x), x1: E, crest: E });
        push(E - climb, y - dip, 0);
        push(E, yEnd, 0);

        const count = knotList.length / 3;
        const typed = Float64Array.from(knotList);
        const heightAt = (at: number) => evalKnots(typed, count, at);
        const rocks = placeRocks(act, A, d, random, fork, gaps, lands, rockSpots, heightAt);
        const relics = placeRelics(act, A, fork, rocks, relicSpots, heightAt);
        const layout = Object.freeze({
            act,
            start: A,
            procedural: true,
            difficulty: d,
            tier,
            fork,
            gaps: freezeList(gaps),
            rocks,
            relics,
            phrases: freezeList(phrases.map((phrase) => Object.freeze(phrase))),
        });
        return { act, layout, knots: typed, count };
    }

    // Obstacles: telegraphed on readable ground (|slope| ≤ .45), never on a
    // landing zone (kicker / table / step faces, 40 u before to 30 u after a
    // chasm), the fork approach, act seams, or within 36 u of another rock.
    function placeRocks(
        act: number,
        A: number,
        d: number,
        random: () => number,
        fork: Fork | null,
        gaps: readonly ChasmGap[],
        lands: [number, number][],
        spots: RockSpot[],
        heightAt: HeightFn
    ): readonly Rock[] {
        const target = libre
            ? act >= 2
                ? Math.round(0.6 + 2.6 * d)
                : 0
            : voyage
              ? act >= 1 && random() < 0.5
                  ? 1
                  : 0
              : 0;
        if (!target || !spots.length) return EMPTY;
        for (let i = spots.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [spots[i], spots[j]] = [spots[j], spots[i]];
        }
        const chosen: Omit<Rock, 'id'>[] = [];
        let lower = 0;
        for (const spot of spots) {
            if (chosen.length >= target) break;
            const pillar = spot.kind === 'pillar';
            const width = pillar ? 2.6 + 1.2 * random() : voyage ? 1.2 : 1.2 + 0.8 * random();
            const rockHeight = pillar ? 1.05 + 0.15 * random() : voyage ? 0.5 + 0.1 * random() : 0.7 + 0.3 * random();
            const x0 = spot.x - width / 2,
                x1 = spot.x + width / 2,
                local = spot.x - A;
            if (local < 24 || local > (voyage ? 180 : 216)) continue;
            if (lands.some(([a, b]) => x1 + 2 >= a && x0 - 2 <= b)) continue;
            if (fork && x1 >= fork.start - 44 && x0 <= fork.start + fork.ramp + 6) continue;
            const underDeck = fork && x1 >= fork.start && x0 <= fork.end;
            if (underDeck && !(libre && d >= 0.5 && lower < 1)) continue;
            if (chosen.some((rock) => Math.abs(rock.x - spot.x) < 36)) continue;
            let ground = -Infinity,
                steep = false;
            for (let px = x0 - 1.1; px <= x1 + 1.1; px += 0.2) {
                ground = Math.max(ground, heightAt(px));
                if (Math.abs(slopeOf(heightAt, px)) > ROCK_MAX_SLOPE - 0.02) steep = true;
            }
            if (steep) continue;
            if (underDeck) lower++;
            chosen.push({
                kind: spot.kind,
                x: round2(spot.x),
                x0: round2(x0),
                x1: round2(x1),
                width: round2(width),
                height: rockHeight,
                top: ground + rockHeight,
                ground: heightAt(spot.x),
            });
        }
        chosen.sort((a, b) => a.x - b.x);
        return freezeList(chosen.map((rock, index) => Object.freeze({ id: act * 16 + index, ...rock })));
    }

    // Relics follow the generated line: crests of rhythm sections and grounded
    // lines along descents (take them riding), the arc of the guaranteed release
    // over kickers and tabletops (a real jump), and mid-gap over each chasm.
    function placeRelics(
        act: number,
        A: number,
        fork: Fork | null,
        rocks: readonly Rock[],
        spots: RelicSpot[],
        heightAt: HeightFn
    ): readonly Relic[] {
        const out: Omit<Relic, 'id'>[] = [];
        const maxLocal = voyage ? 188 : 228;
        const add = (relicKind: string, x: number, y: number, points: number) => {
            const local = x - A;
            if (local < 16 || local > maxLocal || out.length >= 8) return;
            if (rocks.some((rock) => Math.abs(rock.x - x) < 5)) return;
            if (out.some((relic) => Math.abs(relic.x - x) < 4)) return;
            const underDeck = fork && x >= fork.start && x < fork.end;
            out.push({ kind: relicKind, x: round2(x), y, route: underDeck ? 'ground' : null, points });
        };
        const arcRelic = (launch: Launch, fraction: number, points: number, relicKind: string) => {
            let land = null as number | null;
            flyArc(launch, profile, (ax, ay, avy) => {
                if (avy < 0 && ay <= heightAt(ax) + RIDER_FOOT) {
                    land = ax;
                    return true;
                }
                return false;
            });
            if (land === null) return;
            const target = launch.x + (land - launch.x) * fraction;
            let best = null as { x: number; y: number } | null;
            flyArc(launch, profile, (ax, ay) => {
                if (ax >= target) {
                    best = { x: ax, y: ay };
                    return true;
                }
                return false;
            });
            if (best && best.y - (heightAt(best.x) + RIDER_FOOT) >= 1.8) add(relicKind, best.x, best.y - 0.1, points);
        };
        for (const spot of spots) {
            if (spot.kind === 'crest' || spot.kind === 'ground') {
                add(spot.kind, spot.x, heightAt(spot.x) + 1.05, 100);
            } else if (spot.kind === 'arc') {
                const run = holderRun(heightAt, spot.from, spot.lip - 0.3, profile);
                arcRelic(holderLaunch(heightAt, run, profile), 0.42, 150, 'arc');
            } else if (spot.kind === 'gap') {
                const middle = (spot.gap.x0 + spot.gap.x1) / 2;
                let best = null as { x: number; y: number } | null;
                flyArc(spot.launch, profile, (ax, ay) => {
                    if (ax >= middle) {
                        best = { x: ax, y: ay };
                        return true;
                    }
                    return false;
                });
                if (best) add('gap', best.x, best.y - 0.1, 200);
            }
        }
        out.sort((a, b) => a.x - b.x);
        return Object.freeze(out.map((relic, index) => Object.freeze({ id: act * 16 + index, ...relic })));
    }

    function actPlan(act: number) {
        return record(Math.max(0, Math.floor(act))).layout;
    }
    function height(x: number) {
        if (x < ACT_LENGTH) return introHeight(base, x);
        const built = record(Math.floor(x / ACT_LENGTH));
        return evalKnots(built.knots as Float64Array, built.count, x);
    }
    // Knots of a generated act (tests, tools): [x, y, slope] × n, read-only by contract.
    function knots(act: number) {
        return act >= 1 ? record(Math.floor(act)).knots : null;
    }
    return Object.freeze({ seed, mode, kind, actPlan, height, difficulty, knots });
}
