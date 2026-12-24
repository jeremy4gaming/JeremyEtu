import * as THREE from 'three/webgpu';
import { biomeKind } from './world-sequence.ts';
import type { JourneyLevel, JourneySequence } from './runtime/state.ts';
import type { JourneyAssets } from './assets.ts';
import type { HeightFn } from './terrain.ts';
import { prepareDecorBrass } from './scenery/brass.ts';
import { addStepCairns } from './scenery/cairns.ts';
import { addForkMarkers, addLandmarks } from './scenery/heroes.ts';
import { pierMatrices } from './scenery/ground.ts';
import { addProps } from './scenery/props.ts';
import type { SceneryBuild } from './scenery/types.ts';

export { DECK_CLEARANCE, deckFloor } from './scenery/deck.ts';
export { animateScenery } from './scenery/animate.ts';
export { PEBBLES_PER_CHUNK, pebbleMatrices } from './scenery/ground.ts';
export { createChunkInstancePool, fillChunkInstancePool } from './scenery/pool.ts';

function addRuinsDetail(build: SceneryBuild) {
    const { group, level, sequence, start, end, heightAt } = build;
    if (sequence) {
        group.userData['pierMatrices'] = pierMatrices(level, start, end, heightAt, sequence);
        const segments = sequence.segments;
        for (const [i, segment] of segments.entries()) {
            const limit = i === segments.length - 1 ? Infinity : segment.end;
            if (biomeKind(segment.level.id) !== 'ruins' || segment.start >= end || limit <= start) continue;
            addStepCairns(build, { start, end, origin: segment.start, limit }, segment.level, sequence);
        }
    } else if (biomeKind(level.id) === 'ruins') {
        group.userData['pierMatrices'] = pierMatrices(level, start, end, heightAt);
        addStepCairns(build, { start, end, origin: 0, limit: Infinity }, level, level);
    }
}

// With a `sequence` (Voyage), each act follows the level of its own segment, the props mix across a transition, and the
// first act after a boundary has the gate of the new biome as its hero.
export function createSceneryChunk(
    level: JourneyLevel,
    start: number,
    end: number,
    heightAt: HeightFn,
    assets: JourneyAssets,
    sequence: JourneySequence | null = null
) {
    const group = new THREE.Group();
    const build: SceneryBuild = { group, animated: [], level, sequence, start, end, heightAt, assets };
    prepareDecorBrass(assets.scenery);
    addProps(build);
    addForkMarkers(build);
    addLandmarks(build);
    addRuinsDetail(build);
    group.userData['animated'] = build.animated;
    return group;
}
