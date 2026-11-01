import { ACT_LENGTH, SKYWAY_END } from '../WorldSequence.ts';
import { RIDER_FOOT, type Rail as StoryRail } from '../Features.ts';
import {
    CADENCE_MEMORY_AFTER,
    MEMORY_REACH_Y,
    MIN_LOCAL,
    SKYWAY_MEMORY_LIFT,
    SKYWAY_MEMORY_LOCAL,
    THERMAL_MEMORY_MIN_LIFT,
} from './constants.ts';
import { placeCrest } from './crest.ts';
import { cadenceArc, rollOffArc, wingLine } from './lines.ts';
import type { Memory, MemoryKind, StoryWorld } from './types.ts';

// --- Placement per kind (base = world x of the act start) ---
// Flow V2: the deck memory keeps its place relative to the fork's end (22 u
// before it, i.e. act-local 152 on the historical fork); no fork, no memory.
function placeSkyway(world: StoryWorld, base: number, globalAct: number): Memory | null {
    const fork = world.fork ? world.fork(globalAct) : undefined;
    if (fork === null) return null;
    const x = fork ? fork.end - (SKYWAY_END - SKYWAY_MEMORY_LOCAL) : base + SKYWAY_MEMORY_LOCAL;
    const deck = world.deck(x);
    if (deck === null || deck === undefined || !Number.isFinite(deck)) return null;
    return { kind: 'skyway', route: 'skyway', x, y: deck + RIDER_FOOT + SKYWAY_MEMORY_LIFT };
}

// Placement candidate of one rail (rank: 0 parapet on the deck, 1 open air, 2 under the deck).
function cadenceCandidate(
    world: StoryWorld,
    rail: StoryRail,
    base: number,
    maxLocal: number
): { memory: Memory; rank: number } | null {
    if (rail.length < 12) return null;
    const x = rail.x1 + CADENCE_MEMORY_AFTER;
    const local = x - base;
    if (local < MIN_LOCAL || local > maxLocal) return null;
    const y = cadenceArc(rail, x) - 0.2;
    if (Math.abs(rollOffArc(rail, x) - y) <= MEMORY_REACH_Y) return null;
    const deck = world.deck(x);
    const surface = rail.route === 'skyway' ? deck : world.ground(x);
    if (typeof surface !== 'number' || !Number.isFinite(surface) || y < surface + RIDER_FOOT + MEMORY_REACH_Y + 0.1)
        return null;
    const underDeck = rail.route === 'ground' && typeof deck === 'number' && Number.isFinite(deck);
    if (underDeck && y + 0.6 > deck) return null;
    const rank = rail.route === 'skyway' ? 0 : underDeck ? 2 : 1;
    return { memory: { kind: 'cadence', route: rail.route, x, y, railId: rail.id }, rank };
}

function placeCadence(world: StoryWorld, base: number, act: number, maxLocal: number): Memory | null {
    const rails = world.features(act)?.rails ?? [];
    // Preference: a parapet on the deck (skyway + rail), then open-air rails, then under the deck.
    let best: Memory | null = null;
    let bestRank = Infinity;
    for (let i = 0; i < rails.length; i++) {
        const candidate = cadenceCandidate(world, rails[i], base, maxLocal);
        if (candidate && candidate.rank < bestRank) {
            bestRank = candidate.rank;
            best = candidate.memory;
        }
    }
    return best;
}

function placeThermal(world: StoryWorld, base: number, act: number, maxLocal: number): Memory | null {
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

export function placeKind(
    kind: MemoryKind,
    world: StoryWorld,
    start: number,
    localAct: number,
    globalAct: number,
    maxLocal: number
): Memory | null {
    const base = start + localAct * ACT_LENGTH;
    switch (kind) {
        case 'skyway':
            return placeSkyway(world, base, globalAct);
        case 'crest':
            return placeCrest(world, base, maxLocal);
        case 'cadence':
            return placeCadence(world, base, globalAct, maxLocal);
        case 'thermal':
            return placeThermal(world, base, globalAct, maxLocal);
        default:
            return null;
    }
}
