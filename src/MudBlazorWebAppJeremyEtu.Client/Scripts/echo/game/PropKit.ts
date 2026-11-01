// Level props from the Blender-built props.glb: gems and seed-orbs, spring, checkpoint,
// goal arch, thorns, portal frames and pedestals. Skeletal props get their own mixer;
// the many shards share one InstancedMesh. Everything is positioned from level data.
import * as THREE from 'three';
import {
    addArch,
    addCheckpoints,
    addGems,
    addHubPortals,
    addMemories,
    addSprings,
    addThorns,
} from './propkit/Pieces.ts';
import { createGemField, updateCheckpoints, updateMemories, updateSprings } from './propkit/Animate.ts';
import type { Disposable, Gltf, PortalFrame, PropLevel, PropPortal } from './propkit/Types.ts';
export type { Disposable, PropActor, PropLevel, PropPickup, PropPortal, PropSpring } from './propkit/Types.ts';

export function createPropKit(
    gltf: Gltf,
    level: PropLevel,
    parent: THREE.Object3D,
    { portalTexture }: { portalTexture?: (portal: PropPortal) => THREE.Texture | null } = {}
) {
    const group = new THREE.Group();
    group.name = 'PropKit';
    parent.add(group);
    const owned: Disposable[] = [];
    const shards = level.pickups.filter((item) => item.kind !== 'memory');
    const gems = addGems(gltf, shards, group);
    const memories = addMemories(gltf, level, group, owned);
    const springs = addSprings(gltf, level, group, owned);
    const checkpoints = addCheckpoints(gltf, level, group, owned);
    addThorns(gltf, level, group);
    if (level.kind !== 'hub' && level.kind !== 'infini') addArch(gltf, level, group);
    const frames: PortalFrame[] = level.kind === 'hub' ? addHubPortals(gltf, level, group, owned, portalTexture) : [];
    const updateGems = gems ? createGemField(gems, shards) : null;
    return {
        group,
        frames,
        usesGems: !!gems,
        usesMemories: memories.length > 0,
        update(state: { time: number; checkpoint: { x: number } }, dt: number, reduced = false) {
            const step = Math.min(dt, 0.05);
            updateGems?.(state.time, step, reduced);
            updateMemories(memories, step, reduced);
            updateSprings(springs, step, reduced);
            updateCheckpoints(checkpoints, state.checkpoint.x, step, reduced);
        },
        dispose() {
            for (const actor of owned) actor.dispose?.();
            gems?.dispose();
            parent.remove(group);
        },
    };
}
