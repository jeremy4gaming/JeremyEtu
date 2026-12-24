// Pebbles and aqueduct piers of all live chunks share one level-lifetime
// InstancedMesh each (state.chunkInstances): chunks only carry their
// matrices, so streaming never compiles a new shader. Rails and hazards of the
// same visible range are rewritten here too.
import { required } from '../../../shared/required.ts';
import { PEBBLES_PER_CHUNK, createChunkInstancePool, fillChunkInstancePool } from '../../scenery.ts';
import { biomeKind } from '../../world-sequence.ts';
import type { JourneyLevel, JourneyState } from '../state.ts';
import { CHUNK_SIZE } from '../state.ts';
import { fillHazards } from './hazards.ts';
import { fillRails } from './features.ts';
import { isMesh } from '../../../shared/meshes.ts';

// Live chunks: current-2..current+2 (at most 5). Pier chunks hold <= 4 piers.
const LIVE_CHUNKS = 5;
const PIER_CAPACITY = 30;

export function createChunkInstances(state: JourneyState, level: JourneyLevel) {
    const assets = required(state.assets, 'assets'),
        scene = required(state.scene, 'scene');
    const pebble = required(assets.scenery.getObjectByName('Pebble'), 'pebble asset').children[0];
    if (!pebble || !isMesh(pebble)) throw new TypeError('Journey pebble asset is not ready');
    const pebbles = createChunkInstancePool(
        pebble,
        LIVE_CHUNKS * PEBBLES_PER_CHUNK,
        'Journey_pebbles',
        'pebbleMatrices'
    );
    // Piers exist only in ruins chunks (scenery.ts createSceneryChunk).
    const ruins = state.sequence
        ? state.sequence.segments.some((segment) => biomeKind(segment.level.id) === 'ruins')
        : biomeKind(level.id) === 'ruins';
    const pier = ruins ? assets.scenery.getObjectByName('RuinsPier')?.children[0] : null;
    const piers =
        pier && isMesh(pier) ? createChunkInstancePool(pier, PIER_CAPACITY, 'Aqueduct_piers', 'pierMatrices') : null;
    if (piers) piers.mesh.receiveShadow = true;
    // first/last: chunk range currently written (visible chunks only).
    state.chunkInstances = { pebbles, piers, first: 0, last: -1, dirty: true };
    scene.add(pebbles.mesh);
    if (piers) scene.add(piers.mesh);
}

// Marks the shared pebble/pier instances stale when the live chunk set changes
// (updateChunks, also after the rebuild of resetPlayer in simulation.ts) and rewrites them
// immediately, so a frame never draws matrices of a disposed chunk.
export function refreshChunkInstances(state: JourneyState) {
    const pools = state.chunkInstances;
    if (!pools) return;
    pools.dirty = true;
    cullChunkInstances(state);
}

// Pebble/pier extent beyond their chunk (scaled pebble and pier radius, generous).
const INSTANCE_MARGIN = 3;

// Per frame: only chunks overlapping the camera's horizontal view are written,
// as the per-chunk meshes' frustum culling did. The camera never yaws, so the
// orthographic x range is exact. Rewrites only when the range or set changes.
export function cullChunkInstances(state: JourneyState) {
    const pools = state.chunkInstances,
        camera = state.camera;
    if (!pools) return;
    let first = -Infinity,
        last = Infinity;
    if (camera?.isOrthographicCamera) {
        const zoom = camera.zoom || 1;
        first = Math.floor((camera.position.x + camera.left / zoom - INSTANCE_MARGIN) / CHUNK_SIZE);
        last = Math.floor((camera.position.x + camera.right / zoom + INSTANCE_MARGIN) / CHUNK_SIZE);
    }
    if (!pools.dirty && first === pools.first && last === pools.last) return;
    pools.dirty = false;
    pools.first = first;
    pools.last = last;
    fillChunkInstancePool(pools.pebbles, state.chunks, first, last);
    if (pools.piers) fillChunkInstancePool(pools.piers, state.chunks, first, last);
    fillRails(state, first, last);
    fillHazards(state, first, last);
}

export function disposeChunkInstances(state: JourneyState) {
    const pools = state.chunkInstances;
    if (!pools) return;
    for (const pool of [pools.pebbles, pools.piers]) {
        if (!pool) continue;
        pool.mesh.parent?.remove(pool.mesh);
        // Frees the RenderObjects (and their instance uniform buffer); the
        // geometry and material are shared GLB assets.
        pool.mesh.dispose();
    }
    state.chunkInstances = null;
}
