import * as THREE from 'three/webgpu';
import { ACT_LENGTH, biomeKind, forkOfAct, skywayHeight } from '../WorldSequence.ts';
import type { JourneyLevel, JourneySequence } from '../runtime/State.ts';
import type { HeightFn } from '../Terrain.ts';
import type { LayoutSource } from '../WorldSequence.ts';

// Aqueduct (ruins only): piers every 12 u under the full-height deck, from the
// end of the entry ramp (act-local 86, 98 … 146 on the historical fork).
// Flow V2: forks move per act, so piers follow the act's fork and skip deck gaps.
const PIER_SPACING = 12;
const PIER_Z = -3.1;
// The capital tucks 0.05 under the deck's front lip (z -2.57..-3.03), so the
// pier reads as carrying the route without poking above its surface.
const PIER_SINK = 0.65;
const scratch = new THREE.Object3D();
const pebbleScratch = new THREE.Object3D();

// Pier instance matrices of one chunk (fork-relative), or null. The piers of
// every live chunk share one level-lifetime InstancedMesh (see
// createChunkInstancePool): a per-chunk InstancedMesh compiles its own vertex
// shader in three r186 (uniquely named NodeBuffer_<id>).
// With a `sequence` (Voyage), only acts whose own level is ruins carry piers.
function forEachPier(
    source: LayoutSource,
    start: number,
    end: number,
    sequence: JourneySequence | null,
    visit: (x: number) => void
) {
    const first = Math.max(0, Math.floor(start / ACT_LENGTH) - 1);
    for (let act = first; act * ACT_LENGTH < end; act++) {
        if (sequence !== null && biomeKind(sequence.levelOfAct(act).id) !== 'ruins') continue;
        const fork = forkOfAct(source, act);
        if (!fork) continue;
        for (let x = fork.start + fork.ramp; x <= fork.end - fork.ramp - 4; x += PIER_SPACING) {
            if (x < start || x >= end || fork.gaps.some((gap) => x > gap.x0 - 1 && x < gap.x1 + 1)) continue;
            visit(x);
        }
    }
}

export function pierMatrices(
    level: JourneyLevel,
    start: number,
    end: number,
    heightAt: HeightFn,
    sequence: JourneySequence | null = null
) {
    const source = sequence ?? level;
    let count = 0;
    forEachPier(source, start, end, sequence, () => count++);
    if (count === 0) return null;
    const matrices = new Float32Array(count * 16);
    let index = 0;
    forEachPier(source, start, end, sequence, (x) => {
        const ground = heightAt(x);
        const deck = skywayHeight(source, x, ground) ?? ground + 2.8;
        scratch.position.set(x, ground - PIER_SINK, PIER_Z);
        scratch.scale.set(1.12, deck - ground + 0.6, 1.12);
        scratch.updateMatrix();
        scratch.matrix.toArray(matrices, 16 * index++);
    });
    return matrices;
}

// Ground pebbles of one chunk: PEBBLES_PER_CHUNK deterministic instances
// (placement formerly built per chunk in Journey.razor.js / World.js).
export const PEBBLES_PER_CHUNK = 36;
export function pebbleMatrices(start: number, chunkSize: number, heightAt: HeightFn) {
    const matrices = new Float32Array(PEBBLES_PER_CHUNK * 16);
    for (let number = 0; number < PEBBLES_PER_CHUNK; number++) {
        const x = start + (number * chunkSize) / PEBBLES_PER_CHUNK;
        pebbleScratch.position.set(x, heightAt(x) - 0.23, -2.9 - ((number * 7) % 10) * 0.4);
        pebbleScratch.scale.setScalar(0.45 + ((number * 11) % 9) * 0.08);
        pebbleScratch.rotation.set(number, number * 0.4, number * 0.9);
        pebbleScratch.updateMatrix();
        pebbleScratch.matrix.toArray(matrices, 16 * number);
    }
    return matrices;
}
