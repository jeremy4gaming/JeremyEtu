// Shader/pipeline warm-up, once per level, never awaited by selectLevel
// (Start readiness is untouched; state.pipelineWarmup records the cost).
// Without it, three compiles on first use: the landing/pickup rings, speed
// streaks and trail on their first appearance, and every chunk material again
// after the chunks that resetPlayer of simulation.ts rebuilds at Start (a pipeline, its
// programs and node state are released as soon as no RenderObject uses them).
//  1. compile: renderer.compileAsync() on the transient effects plus per-level
//     "keepers" (createPipelineKeepers of world.ts: one degenerate 3-vertex mesh per
//     chunk material/attribute layout, including GLB props of later acts).
//     Pipelines are created asynchronously (no GPU stall). three shares the
//     shaders built by compileAsync() with the scene pass of the render pipeline
//     (RenderContext.stateKey), so the renderer's own target is left untouched:
//     forcing the pass target here made the pass read and write the "output"
//     texture in the same render pass (WebGPU validation errors every frame).
//  2. frames: WARMUP_BATCH items per frame join the real frame (keepers in the
//     scene, transients shown at their parked off-screen spots, zero opacity or
//     zero instances): their node state is built in the frame's own render
//     context and the keepers then hold pipeline, programs and node state for
//     the level, so chunk streaming and the Start rebuild reuse them. Nothing
//     visible is drawn: keepers are zero-area, transients are off-screen.
// Keepers are disposed by World.clearScene.
import type * as THREE from 'three/webgpu';
import { hasDrawRange } from '../../render-quality.ts';
import type { JourneyLevel, JourneyState } from '../state.ts';
import { createPipelineKeepers } from '../world.ts';
import { required } from '../../../shared/required.ts';

export interface PipelineWarmup {
    level: JourneyLevel | null;
    renderer: THREE.WebGPURenderer;
    done: boolean;
    compiling: boolean;
    error: string | null;
    started: number;
    compileMs: number;
    ms: number;
    programs: number;
    keepers: THREE.Group | null;
    keeperMeshes: THREE.Mesh[];
    queue: THREE.Object3D[];
    cursor: number;
    batchEnd: number;
    saved: boolean[];
}

const WARMUP_BATCH = 4;

// start() swaps state.level for the seeded copy that the run rides (same scene, materials and assets): the warm-up keys
// on the authored level, and is not done again at every run.
const sameScene = (a: JourneyLevel | null, b: JourneyLevel | null) => (a?.base ?? a) === (b?.base ?? b);

/** The scene of the level has been drawn, and its warm-up has not begun: it never competes with loading. */
export function warmupDue(state: JourneyState, warmup: PipelineWarmup | null) {
    if (!state.levelReady || !state.level || !state.landingPulse) return false;
    if (!warmup) return true;
    return (warmup.done || warmup.renderer !== state.renderer) && !sameScene(warmup.level, state.level);
}

/** The warm-up is still building for this renderer: the image carries its batch. */
export const isWarmFrame = (state: JourneyState, warmup: PipelineWarmup | null): warmup is PipelineWarmup =>
    warmup !== null && !warmup.done && warmup.renderer === state.renderer;

export function startPipelineWarmup(state: JourneyState) {
    const renderer = required(state.renderer, 'renderer'),
        scene = required(state.scene, 'scene');
    const camera = required(state.camera, 'camera'),
        level = state.level;
    const warmup: PipelineWarmup = {
        level,
        renderer,
        done: false,
        compiling: false,
        error: null,
        started: performance.now(),
        compileMs: 0,
        ms: 0,
        programs: 0,
        keepers: null,
        keeperMeshes: [],
        queue: [],
        cursor: 0,
        batchEnd: 0,
        saved: [],
    };
    state.pipelineWarmup = warmup;
    const programsBefore = renderer.info.memory.programs;
    const keepers = createPipelineKeepers(state);
    warmup.keepers = keepers;
    const transients = transientMeshes(state);
    const roots = [keepers, ...transients];
    warmup.compiling = true;
    const current = () => sameScene(state.level, level) && state.renderer === renderer;
    const compile = compileRoots(renderer, camera, scene, roots, current);
    warmup.keeperMeshes = [...keepers.children] as THREE.Mesh[];
    warmup.queue = [...warmup.keeperMeshes, ...transients];
    keepers.clear();
    void compile
        .catch((error) => {
            warmup.error = String(error?.message ?? error);
        })
        .then(() => {
            warmup.compiling = false;
            warmup.compileMs = performance.now() - warmup.started;
            warmup.programs = renderer.info.memory.programs - programsBefore;
            if (!current() || warmup.error) {
                // Level switch or dispose meanwhile: clearScene already released these
                // objects, but compileAsync may have re-created renderer data since.
                releaseWarmupObjects(warmup.queue);
                finishWarmup(state, warmup);
            }
        });
}

// Transient meshes shown in the warm-up frames (this order is the compile and batch order).
function transientMeshes(state: JourneyState): THREE.Object3D[] {
    const candidates: (THREE.Object3D | null | undefined)[] = [...effectMeshes(state), ...systemMeshes(state)];
    return candidates.filter((object): object is THREE.Object3D => Boolean(object));
}

function effectMeshes(state: JourneyState): (THREE.Object3D | null | undefined)[] {
    const featureMeshes = state.featureMeshes,
        stormWall = state.stormWall;
    return [
        state.landingPulse,
        state.pickupConfirmation,
        state.trailPool?.mesh,
        state.chunkInstances?.piers?.mesh,
        featureMeshes?.rails,
        featureMeshes?.thermals,
        featureMeshes?.hazards,
        stormWall?.wall,
        stormWall?.streaks,
        state.memoryRelics?.bells,
        state.memoryRelics?.halos,
    ];
}

function systemMeshes(state: JourneyState): (THREE.Object3D | null | undefined)[] {
    return [
        ...(state.wildlife?.meshes ?? []),
        ...(state.weatherParticles?.meshes ?? []),
        // Parked ghost rider + record flag (prepareGhostWarmup of ghost.ts), so the first record-seed run does not compile them.
        ...(state.ghostWarm ?? []),
        ...state.speedStreaks,
    ];
}

/** One root after the other: each one leaves the images of the game some time, which all of them together would take. */
async function compileRoots(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
    roots: THREE.Object3D[],
    current: () => boolean
) {
    for (const root of roots) if (current()) await compileHidden(renderer, camera, scene, root);
}

// compileAsync only projects objects that are visible and in the frustum,
// and does so synchronously before its first await: force, call, restore.
function compileHidden(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
    root: THREE.Object3D
): Promise<void> {
    const { visible } = root;
    const culled: THREE.Object3D[] = [];
    root.visible = true;
    root.traverse((object) => {
        if (!object.frustumCulled) return;
        object.frustumCulled = false;
        culled.push(object);
    });
    try {
        return renderer.compileAsync(root, camera, scene);
    } finally {
        root.visible = visible;
        for (const object of culled) object.frustumCulled = true;
    }
}

export function beginWarmupFrame(state: JourneyState, warmup: PipelineWarmup) {
    if (warmup.compiling) return;
    if (!sameScene(state.level, warmup.level) || state.renderer !== warmup.renderer || !warmup.keepers) {
        finishWarmup(state, warmup);
        return;
    }
    if (warmup.cursor === 0 && !warmup.keepers.parent) required(state.scene, 'scene').add(warmup.keepers);
    const saved = warmup.saved;
    saved.length = 0;
    const end = Math.min(warmup.queue.length, warmup.cursor + WARMUP_BATCH);
    for (let index = warmup.cursor; index < end; index++) {
        const item = required(warmup.queue[index], 'warmup.queue[index]');
        if (item.userData['pipelineKeeper']) {
            warmup.keepers.add(item);
            continue;
        }
        saved.push(item.visible, item.frustumCulled);
        // An idle mesh with an empty draw range (weather streaks / banks
        // in clear weather) would issue a zero-index draw. Its pipeline is held by
        // its keeper (createPipelineKeepers of world.ts) and was compiled above.
        if (!hasDrawRange(item)) continue;
        item.visible = true;
        item.frustumCulled = false;
    }
    warmup.batchEnd = end;
}

export function endWarmupFrame(state: JourneyState, warmup: PipelineWarmup) {
    if (warmup.compiling || warmup.done) return;
    const saved = warmup.saved;
    let cursor = 0;
    for (let index = warmup.cursor; index < warmup.batchEnd; index++) {
        const item = required(warmup.queue[index], 'warmup.queue[index]');
        if (item.userData['pipelineKeeper']) continue;
        item.visible = required(saved[cursor++], 'saved visibility');
        item.frustumCulled = required(saved[cursor++], 'saved frustumCulled');
    }
    warmup.cursor = warmup.batchEnd;
    if (warmup.cursor >= warmup.queue.length) finishWarmup(state, warmup);
}

function finishWarmup(_state: JourneyState, warmup: PipelineWarmup) {
    // Keepers leave the scene but stay alive (holding their RenderObjects).
    warmup.keepers?.parent?.remove(warmup.keepers);
    warmup.ms = performance.now() - warmup.started;
    warmup.queue = [];
    warmup.done = true;
}

function releaseWarmupObjects(objects: THREE.Object3D[]) {
    for (const root of objects) {
        root.traverse((object) => {
            try {
                object.dispatchEvent({ type: 'dispose' });
                const geometry = (object as { geometry?: THREE.BufferGeometry }).geometry;
                if (geometry?.userData['pipelineKeeper']) geometry.dispose();
            } catch {
                /* renderer already disposed */
            }
        });
    }
}
