// --- Voyage memories (« souvenirs »): small warm brass bells with a soft halo ---
// Two InstancedMeshes (bell + additive halo), 6 slots = the current and next
// chapter's 3 memories each. No textures; the bright colour feeds the bloom.
// A found memory pops (swells and fades for MEMORY_POP s), then stays hidden.
import * as THREE from 'three/webgpu';
import { required } from '../../../shared/required.ts';
import type { JourneyState } from '../State.ts';
import type { MemoryRelicPool } from './types.ts';

const MEMORY_SLOTS = 6;
const MEMORY_POP = 0.45;
const MEMORY_VIEW = 90; // u around the rider where relics are drawn

type StoryModel = NonNullable<JourneyState['story']>;
type StoryFound = NonNullable<JourneyState['storyFound']>;

function createMemoryRelics(state: JourneyState): MemoryRelicPool {
    const profilePoints: [number, number][] = [
        [0.02, 0.44],
        [0.07, 0.42],
        [0.1, 0.36],
        [0.12, 0.24],
        [0.15, 0.12],
        [0.22, 0.03],
        [0.25, 0],
        [0.21, 0.01],
        [0.13, 0.1],
        [0.1, 0.22],
        [0.06, 0.34],
        [0.02, 0.37],
    ];
    const profile = profilePoints.map(([x, y]) => new THREE.Vector2(x, y - 0.2));
    const bellMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.3, 0.55) });
    const haloMaterial = new THREE.MeshBasicMaterial({
        color: 0xffc978,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    const bells = new THREE.InstancedMesh(new THREE.LatheGeometry(profile, 10), bellMaterial, MEMORY_SLOTS);
    const halos = new THREE.InstancedMesh(new THREE.RingGeometry(0.28, 0.62, 24), haloMaterial, MEMORY_SLOTS);
    for (const mesh of [bells, halos]) {
        mesh.name = mesh === bells ? 'JourneyMemoryBells' : 'JourneyMemoryHalos';
        mesh.frustumCulled = false;
        mesh.visible = false;
        if (THREE.DynamicDrawUsage !== undefined) mesh.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
        mesh.instanceMatrix.array.fill(0);
        state.scene?.add(mesh);
    }
    state.memoryRelics = {
        bells,
        halos,
        story: null,
        first: -1,
        pop: new Float64Array(MEMORY_SLOTS),
        seen: new Uint8Array(MEMORY_SLOTS),
        dummy: new THREE.Object3D(),
    };
    return state.memoryRelics;
}

function writeRelic(
    pool: MemoryRelicPool,
    slot: number,
    x: number,
    y: number,
    z: number,
    scale: number,
    sway: number,
    spin: number
) {
    const dummy = pool.dummy;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, spin, sway);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    pool.bells.setMatrixAt(slot, dummy.matrix);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(scale * (0.9 + 0.1 * Math.sin(spin * 1.7)));
    dummy.position.z = z - 0.05;
    dummy.updateMatrix();
    pool.halos.setMatrixAt(slot, dummy.matrix);
}

function hideRelic(pool: MemoryRelicPool, slot: number) {
    const offset = slot * 16;
    const bells = pool.bells.instanceMatrix.array,
        halos = pool.halos.instanceMatrix.array;
    bells[offset] = bells[offset + 5] = bells[offset + 10] = 0;
    halos[offset] = halos[offset + 5] = halos[offset + 10] = 0;
}

function memoryAt(chapters: StoryModel['chapters'], first: number, slot: number) {
    return chapters[first + ((slot / 3) | 0)]?.memories[slot % 3];
}

// A new story or chapter window: slots are re-bound, nothing pops.
function rebindRelics(pool: MemoryRelicPool, story: StoryModel, found: StoryFound, first: number) {
    pool.story = story;
    pool.first = first;
    pool.pop.fill(0);
    for (let slot = 0; slot < MEMORY_SLOTS; slot++) {
        const memory = memoryAt(story.chapters, first, slot);
        pool.seen[slot] = memory ? required(found[memory.slot], 'storyFound[memory.slot]') : 1;
    }
}

export function updateMemoryRelics(state: JourneyState, delta: number, timestamp: number) {
    if (!state.scene || !state.storyFound) return;
    const pool = state.memoryRelics ?? createMemoryRelics(state);
    const story = state.story;
    if (!story) return;
    const chapters = story.chapters;
    const first = state.storyChapter ?? 0;
    if (pool.story !== state.story || pool.first !== first) rebindRelics(pool, story, state.storyFound, first);
    const t = timestamp * 0.001;
    let visible = false;
    for (let slot = 0; slot < MEMORY_SLOTS; slot++) {
        const memory = memoryAt(chapters, first, slot);
        if (!memory || Math.abs(memory.x - state.x) > MEMORY_VIEW) {
            hideRelic(pool, slot);
            continue;
        }
        const found = state.storyFound[memory.slot] === 1;
        if (found && !pool.seen[slot]) {
            pool.seen[slot] = 1;
            pool.pop[slot] = MEMORY_POP;
        }
        const phase = slot * 1.9;
        const bob = Math.sin(t * 2.1 + phase) * 0.12;
        if (found) {
            const popLeft = required(pool.pop[slot], 'pool.pop[slot]');
            if (popLeft <= 0) {
                hideRelic(pool, slot);
                continue;
            }
            const remaining = Math.max(0, popLeft - delta);
            pool.pop[slot] = remaining;
            const k = remaining / MEMORY_POP;
            writeRelic(
                pool,
                slot,
                memory.x,
                memory.y + bob + (1 - k) * 0.6,
                -1.2,
                1.35 * (1 + (1 - k) * 1.2) * k,
                0,
                t * 6 + phase
            );
        } else {
            writeRelic(
                pool,
                slot,
                memory.x,
                memory.y + bob,
                -1.2,
                1.35,
                Math.sin(t * 1.7 + phase) * 0.22,
                t * 0.9 + phase
            );
        }
        visible = true;
    }
    pool.bells.visible = pool.halos.visible = visible;
    pool.bells.instanceMatrix.needsUpdate = true;
    pool.halos.instanceMatrix.needsUpdate = true;
}
