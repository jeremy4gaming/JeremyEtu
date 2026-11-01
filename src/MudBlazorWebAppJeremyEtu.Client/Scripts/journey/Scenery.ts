import * as THREE from 'three/webgpu';
import { biomeKind } from './WorldSequence.ts';
import type { JourneyLevel, JourneySequence } from './runtime/State.ts';
import type { JourneyAssets } from './Assets.ts';
import type { HeightFn } from './Terrain.ts';
import { prepareDecorBrass } from './scenery/brass.ts';
import { addStepCairns } from './scenery/cairns.ts';
import { addForkMarkers, addLandmarks } from './scenery/heroes.ts';
import { pierMatrices } from './scenery/ground.ts';
import { addProps } from './scenery/props.ts';
import { requiredNode } from './scenery/nodes.ts';
import type { SceneryBuild, SceneryEnvironment } from './scenery/types.ts';

export type { BrassMaterial, ChunkInstancePool, DecorNode, SceneryEnvironment } from './scenery/types.ts';
export { DECK_CLEARANCE, deckFloor } from './scenery/deck.ts';
export { BALLOON, animateScenery } from './scenery/animate.ts';
export { PEBBLES_PER_CHUNK, pebbleMatrices, pierMatrices } from './scenery/ground.ts';
export { createChunkInstancePool, fillChunkInstancePool } from './scenery/pool.ts';

// The director passes the environment; keep the GLB material fallback
// for callers still using the original five-argument API.
function addRidges(build: SceneryBuild, environment: SceneryEnvironment | null | undefined) {
    const { group, assets, start } = build;
    for (const [layer, name] of ['Distant_ridge_0', 'Distant_ridge_1', 'Distant_ridge_2'].entries()) {
        const template = requiredNode(assets.landscape, name) as THREE.Mesh;
        const ridge = new THREE.Mesh(template.geometry, environment?.ridgeMaterials?.[layer] ?? template.material);
        ridge.position.x = start;
        group.add(ridge);
    }
}

function addRuinsDetail(build: SceneryBuild) {
    const { group, level, sequence, start, end, heightAt } = build;
    if (sequence) {
        group.userData.pierMatrices = pierMatrices(level, start, end, heightAt, sequence);
        const segments = sequence.segments;
        for (let i = 0; i < segments.length; i++) {
            const segment = segments[i];
            const limit = i === segments.length - 1 ? Infinity : segment.end;
            if (biomeKind(segment.levelId) !== 'ruins' || segment.start >= end || limit <= start) continue;
            addStepCairns(build, { start, end, origin: segment.start, limit }, segment.level, sequence);
        }
    } else if (biomeKind(level.id) === 'ruins') {
        group.userData.pierMatrices = pierMatrices(level, start, end, heightAt);
        addStepCairns(build, { start, end, origin: 0, limit: Infinity }, level, level);
    }
}

// `sequence` (optional, Voyage): acts follow their own segment's level, props
// mix across a transition by a deterministic dither, the act hero after a
// boundary is the new biome's gate. Without it the historical path is unchanged.
export function createSceneryChunk(
    level: JourneyLevel,
    start: number,
    end: number,
    heightAt: HeightFn,
    assets: JourneyAssets,
    environment: SceneryEnvironment | null | undefined,
    sequence: JourneySequence | null = null
) {
    const group = new THREE.Group();
    const build: SceneryBuild = { group, animated: [], level, sequence, start, end, heightAt, assets };
    prepareDecorBrass(assets.scenery);
    // With the environment's camera-scrolled parallax layers the per-chunk ridge
    // copies would only be stripped again (World.stripDistantRidges): skip them.
    if (!environment?.parallaxMeshes) addRidges(build, environment);
    addProps(build);
    addForkMarkers(build);
    addLandmarks(build);
    addRuinsDetail(build);
    group.userData.animated = build.animated;
    return group;
}
