// Streamed 48-unit chunks: terrain tiles, skyway decks, scenery, landmarks and the
// pickups (relics, guides, high/low shards) of each chunk, kept current-2..current+2.
import * as THREE from 'three/webgpu';
import type { Group, Object3D } from 'three/webgpu';
import { createLandmarks } from '../../Landmarks.ts';
import { createSceneryChunk, pebbleMatrices } from '../../Scenery.ts';
import {
    ACT_LENGTH,
    SKYWAY_END,
    SKYWAY_START,
    actLayout,
    rewardOffset,
    skywayHeight,
    skywayProfileHeight,
} from '../../WorldSequence.ts';
import type { JourneyLevel, JourneyState } from '../State.ts';
import { CHUNK_SIZE } from '../State.ts';
import { course, terrainHeight } from '../Track.ts';
import { disposeObject } from './dispose.ts';
import { refreshChunkInstances } from './chunkInstances.ts';
import { required } from './helpers.ts';
import { addSkyways, terrainAsset } from './terrain.ts';
import type { AddPickup } from './types.ts';

type ActLayout = NonNullable<ReturnType<typeof actLayout>>;
type Fork = NonNullable<ActLayout['fork']>;
type ChunkContext = {
    state: JourneyState;
    group: Group;
    level: JourneyLevel;
    assets: NonNullable<JourneyState['assets']>;
    environment: NonNullable<JourneyState['environment']>;
    track: NonNullable<JourneyState['track']>;
    sequence: NonNullable<JourneyState['sequence']> | null;
    start: number;
    end: number;
};

// Keeps chunks current-2..current+2 alive; rebuilds state.collectibles.
export function updateChunks(state: JourneyState) {
    if (!state.level) return;
    const current = Math.floor(state.x / CHUNK_SIZE);
    for (let index = Math.max(0, current - 2); index <= current + 2; index++) {
        if (!state.chunks.has(index)) state.chunks.set(index, buildChunk(state, index));
    }
    for (const [index, chunk] of state.chunks) {
        if (index >= current - 2 && index <= current + 2) continue;
        for (const pickup of chunk.userData.pickups) state.collected.delete(pickup.id);
        disposeObject(state, chunk);
        state.chunks.delete(index);
    }
    refreshChunkInstances(state);
    state.collectibles = [...state.chunks.values()].flatMap((chunk) => chunk.userData.pickups);
}

function attachTo(group: Group, object: Object3D) {
    object.parent?.remove(object);
    group.add(object);
}

function buildChunk(state: JourneyState, index: number) {
    const level = required(state.level, 'level'),
        assets = required(state.assets, 'assets');
    const environment = required(state.environment, 'environment'),
        track = required(state.track, 'track');
    const start = index * CHUNK_SIZE,
        end = start + CHUNK_SIZE;
    const group = new THREE.Group();
    group.userData.pickups = [];
    required(state.scene, 'scene').add(group);
    const chunk: ChunkContext = {
        state,
        group,
        level,
        assets,
        environment,
        track,
        sequence: state.sequence ?? null,
        start,
        end,
    };
    addChunkGround(chunk);
    addChunkPickups(chunk);
    return group;
}

// Terrain tiles, skyway decks, scenery and landmarks; the chunk keeps only its
// pebble and pier matrices (the shared instances live in state.chunkInstances).
function addChunkGround(chunk: ChunkContext) {
    const { state, group, level, assets, environment, track, sequence, start, end } = chunk;
    attachTo(group, terrainAsset(state, 'Track', start, environment.sandMaterial));
    attachTo(group, terrainAsset(state, 'Cliff_fill', start, environment.sandWallMaterial));
    attachTo(group, terrainAsset(state, 'Foreground', start, environment.sandMaterial));
    addSkyways(state, group, start, end);
    const scenery = createSceneryChunk(level, start, end, track.terrainHeight, assets, environment, sequence);
    group.userData.scenery = scenery;
    attachTo(group, scenery);
    attachTo(group, createLandmarks(level, start, end, track.terrainHeight, assets.sandstone, sequence));
    group.userData.pebbleMatrices = pebbleMatrices(start, CHUNK_SIZE, track.terrainHeight);
    group.userData.pierMatrices = scenery.userData.pierMatrices ?? null;
}

function addChunkPickups(chunk: ChunkContext) {
    const { state, group, level, assets, sequence, start, end } = chunk;
    const addPickup: AddPickup = (x, y, id, route, points = 100) => {
        const pickupGroup = required(assets.scenery.getObjectByName('Relic'), 'relic asset').clone(true);
        pickupGroup.position.set(x, y, -1.4);
        pickupGroup.visible = !state.collected.has(id);
        attachTo(group, pickupGroup);
        group.userData.pickups.push({ mesh: pickupGroup, x, y, id, route, points });
    };
    if (sequence) {
        addSequencePickups(state, sequence, start, end, addPickup);
    } else {
        addLevelPickups(state, level, start, end, addPickup);
    }
    addActPickups(chunk, addPickup);
}

// Flow V2: a seeded level keeps its authored relics in the intro act only.
function addLevelPickups(state: JourneyState, level: JourneyLevel, start: number, end: number, addPickup: AddPickup) {
    const limit = level.plan ? ACT_LENGTH : Infinity;
    const lap = Math.floor(start / level.length);
    for (let cycle = Math.max(0, lap - 1); cycle <= lap + 1; cycle++) {
        level.pickups.forEach((pickup, number) => {
            const x = cycle * level.length + pickup.x;
            if (x < start || x >= end || x >= limit) return;
            const id = `${cycle}:${number}`;
            addPickup(x, terrainHeight(state, x) + Math.min(pickup.y * 0.43, 2.2) + 0.35, id, null);
        });
    }
}

function addActPickups(chunk: ChunkContext, addPickup: AddPickup) {
    const { state, start, end } = chunk;
    const source = course(state);
    for (let act = Math.max(0, Math.floor(start / ACT_LENGTH) - 1); act * ACT_LENGTH < end; act++) {
        const layout = actLayout(source, act);
        // Generated acts: relics on the generated line (crests, arcs, gaps).
        const relics = layout?.relics;
        if (relics) {
            for (let i = 0; i < relics.length; i++) {
                const relic = relics[i];
                if (relic.x >= start && relic.x < end)
                    addPickup(relic.x, relic.y, `p:${relic.id}`, relic.route, relic.points);
            }
        }
        const fork = layout?.fork;
        if (!layout || !fork) continue;
        addForkPickups(chunk, addPickup, source, act, layout, fork);
    }
}

// The guide line before the fork and the reward line along it: each lane offers a
// different collection opportunity.
function addForkPickups(
    chunk: ChunkContext,
    addPickup: AddPickup,
    source: ReturnType<typeof course>,
    act: number,
    layout: ActLayout,
    fork: Fork
) {
    const { state, level, sequence, start, end } = chunk;
    // Voyage: the act's own level and chapter-local act (introductory line in each act 0).
    const actLevel = sequence ? sequence.levelOfAct(act) : level;
    const rewardAct = sequence ? sequence.localAct(act) : act;
    // The historical rows (act-local 92…156 on the 62–174 fork) scale onto this fork.
    const scale = (fork.end - fork.start) / (SKYWAY_END - SKYWAY_START);
    const along = (offset: number) =>
        fork.start +
        (offset - SKYWAY_START) * scale +
        (layout.procedural ? 0 : rewardOffset(required(actLevel, 'act level').id, rewardAct, offset));
    // A short visible lead-in and reward line identify the decision well
    // before the fork; each lane offers a different collection opportunity.
    for (const offset of [SKYWAY_START - 18, SKYWAY_START - 12, SKYWAY_START - 6]) {
        const x = fork.start + offset - SKYWAY_START;
        if (x >= start && x < end) addPickup(x, terrainHeight(state, x) + 1.05, `guide:${act}:${offset}`, null, 50);
    }
    addRewardPickups(chunk, addPickup, source, act, along);
    const lowX = along(90);
    if (lowX >= start && lowX < end) addPickup(lowX, terrainHeight(state, lowX) + 1.1, `low:${act}:90`, 'ground', 100);
}

function addRewardPickups(
    chunk: ChunkContext,
    addPickup: AddPickup,
    source: ReturnType<typeof course>,
    act: number,
    along: (offset: number) => number
) {
    const { state, start, end } = chunk;
    for (const offset of [92, 108, 124, 140, 156]) {
        const x = along(offset);
        if (x < start || x >= end) continue;
        const ground = terrainHeight(state, x);
        // Over a deck gap the shard hangs higher: jump the gap to take it.
        const deck = skywayHeight(source, x, ground);
        addPickup(
            x,
            deck !== null ? deck + 1.05 : (skywayProfileHeight(source, x, ground) ?? 0) + 1.9,
            `high:${act}:${offset}`,
            'skyway',
            150
        );
        if ((offset === 108 || offset === 140) && x + 2 < end) {
            addPickup(x + 2, terrainHeight(state, x + 2) + 1.1, `low:${act}:${offset}`, 'ground', 100);
        }
    }
}

// Voyage: each segment's authored relics with segment-local laps, only inside
// the segment (the last one continues), placed on the blended terrain with the
// same offsets as Libre, so ground reach is unchanged across a transition.
function addSequencePickups(
    state: JourneyState,
    sequence: NonNullable<JourneyState['sequence']>,
    start: number,
    end: number,
    addPickup: AddPickup
) {
    const segments = sequence.segments;
    for (let i = 0; i < segments.length; i++) {
        const segment = segments[i],
            level = segment.level,
            origin = segment.start;
        // Flow V2: a seeded chapter keeps its authored relics in its intro act only.
        const limit = Math.min(
            i === segments.length - 1 ? Infinity : segment.end,
            level.plan ? origin + ACT_LENGTH : Infinity
        );
        if (origin >= end || limit <= start) continue;
        const lap = Math.floor((start - origin) / level.length);
        for (let cycle = Math.max(0, lap - 1); cycle <= lap + 1; cycle++) {
            level.pickups.forEach((pickup, number) => {
                const x = origin + cycle * level.length + pickup.x;
                if (x < start || x >= end || x >= limit) return;
                addPickup(
                    x,
                    terrainHeight(state, x) + Math.min(pickup.y * 0.43, 2.2) + 0.35,
                    `${segment.index}:${cycle}:${number}`,
                    null
                );
            });
        }
    }
}
