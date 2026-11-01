import { ACT_LENGTH, SKYWAY_END, SKYWAY_RAMP, SKYWAY_START } from './constants.ts';
import { biomeKind } from './biome.ts';
import type { Chasm, Fork, Layout, LayoutSource, Obstacle, TerrainPhrase } from './types.ts';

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
const EMPTY_LIST: readonly never[] = Object.freeze([]);
const LAYOUT_CACHE = 64;
const layoutCaches: WeakMap<LayoutSource, (Layout | undefined)[]> = new WeakMap();
export const DIFFICULTY_TIERS = Object.freeze(['calme', 'éveil', 'élan', 'vertige', 'expert']);

export function actLayout(source: LayoutSource | null | undefined, act: number): Layout | null {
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

function buildLayout(source: LayoutSource, act: number): Layout {
    if (source.segmentAt && source.segmentOfAct) {
        const segment = source.segmentOfAct(act);
        return shiftLayout(actLayout(segment.level, act - segment.startAct) as Layout, segment.start, act);
    }
    if (source.plan) return source.plan.actPlan(act);
    return legacyLayout(source, act);
}

// Also Terrain.js's act 0 of a seeded level (the authored intro keeps its fork).
export function legacyLayout(level: LayoutSource | null | undefined, act: number, difficulty: number = 0): Layout {
    const start = act * ACT_LENGTH;
    return Object.freeze({
        act,
        start,
        procedural: false,
        difficulty,
        tier: 0,
        fork: Object.freeze({
            act,
            start: start + SKYWAY_START,
            end: start + SKYWAY_END,
            ramp: SKYWAY_RAMP,
            arch: biomeKind(level?.id) === 'canyon' ? 5 : 4,
            skew: 1,
            gaps: EMPTY_LIST,
        }),
        gaps: EMPTY_LIST,
        rocks: EMPTY_LIST,
        relics: null,
        phrases: EMPTY_LIST,
    });
}

// Deep copy with world positions shifted (a Voyage segment); ids and act indices
// follow the global act. Allocates once per act (cached by actLayout).
const POSITION_KEYS = new Set(['x', 'x0', 'x1', 'start', 'end', 'lip', 'crest', 'edge', 'land', 'release']);
const ID_STRIDE = 16;
function shiftLayout(layout: Layout, offset: number, act: number): Layout {
    if (offset === 0 && layout.act === act) return layout;
    const dAct = act - layout.act;
    const shift: (value: unknown) => unknown = (value) => {
        if (Array.isArray(value)) return value.length ? Object.freeze(value.map(shift)) : EMPTY_LIST;
        if (!value || typeof value !== 'object') return value;
        const out: Record<string, unknown> = {};
        const record = value as Record<string, unknown>;
        for (const key of Object.keys(record)) {
            const item = record[key];
            if (typeof item === 'number') {
                out[key] = POSITION_KEYS.has(key)
                    ? item + offset
                    : key === 'id'
                      ? item + dAct * ID_STRIDE
                      : key === 'act'
                        ? item + dAct
                        : item;
            } else out[key] = shift(item);
        }
        return Object.freeze(out);
    };
    return shift(layout) as Layout;
}

export function forkOfAct(source: LayoutSource | null | undefined, act: number): Fork | null {
    return actLayout(source, act)?.fork ?? null;
}

// The fork of the act holding x (null: none, or x < 0).
export function forkAt(source: LayoutSource | null | undefined, x: number): Fork | null {
    return x >= 0 ? forkOfAct(source, Math.floor(x / ACT_LENGTH)) : null;
}

// Chasm whose void (x0, x1) holds x, or null. Pure, allocation-free.
export function gapAt(source: LayoutSource | null | undefined, x: number): Chasm | null {
    if (!(x >= 0)) return null;
    const gaps = actLayout(source, Math.floor(x / ACT_LENGTH))?.gaps ?? EMPTY_LIST;
    for (let i = 0; i < gaps.length; i++) if (x > gaps[i].x0 && x < gaps[i].x1) return gaps[i];
    return null;
}

// The hazard spanning x on the lower line: a chasm or an obstacle, else null.
// (For later waves: storm pacing, HUD chevrons.)
export function hazardAt(source: LayoutSource | null | undefined, x: number): Chasm | Obstacle | null {
    const gap = gapAt(source, x);
    if (gap || !(x >= 0)) return gap;
    const rocks = actLayout(source, Math.floor(x / ACT_LENGTH))?.rocks ?? EMPTY_LIST;
    for (let i = 0; i < rocks.length; i++) if (x >= rocks[i].x0 && x <= rocks[i].x1) return rocks[i];
    return null;
}

// Terrain phrase (segment of the Terrain.js library) holding x, or null
// (authored acts). Named `phraseAt` because Sequence.segmentAt is the biome segment.
export function phraseAt(source: LayoutSource | null | undefined, x: number): TerrainPhrase | null {
    if (!(x >= 0)) return null;
    const phrases = actLayout(source, Math.floor(x / ACT_LENGTH))?.phrases ?? EMPTY_LIST;
    for (let i = 0; i < phrases.length; i++) if (x >= phrases[i].x0 && x < phrases[i].x1) return phrases[i];
    return null;
}

// Tier (0 calme … 4 expert) of the act holding x.
export function difficultyTier(source: LayoutSource | null | undefined, x: number) {
    return actLayout(source, Math.max(0, Math.floor(x / ACT_LENGTH)))?.tier ?? 0;
}
