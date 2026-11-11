import * as THREE from 'three/webgpu';
import type { CheckpointEntry, MemoryEntry, PropPickup, SpringEntry } from './Types.ts';

// Pilote les gemmes instanciées : une gemme ramassée tourne et rétrécit en 0,18 s, les autres tournent et oscillent.
// Les objets de calcul appartiennent au champ, donc chaque niveau les réutilise.
export function createGemField(gems: THREE.InstancedMesh, shards: PropPickup[]) {
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    const axis = new THREE.Vector3(0, 1, 0);
    const pops = new Map<PropPickup, number>();
    return (time: number, step: number, reduced: boolean) => {
        shards.forEach((item, index) => {
            let size = 1.45;
            if (item.collected) {
                const age = pops.get(item) ?? 0;
                pops.set(item, age + step);
                size = age < 0.18 ? 1.45 * (1 + (age / 0.18) * 0.5) * (1 - age / 0.18) : 0;
            }
            const spin = reduced ? 0.4 : time * 2.2 + item.x;
            const bob = reduced ? 0 : Math.sin(time * 2.4 + item.x * 1.7) * 0.06;
            position.set(item.x, item.y + bob, 3.1);
            quaternion.setFromAxisAngle(axis, spin);
            scale.setScalar(size);
            matrix.compose(position, quaternion, scale);
            gems.setMatrixAt(index, matrix);
        });
        gems.instanceMatrix.needsUpdate = true;
    };
}

export function updateMemories(memories: MemoryEntry[], step: number, reduced: boolean) {
    for (const entry of memories) {
        entry.actor.root.visible = !entry.item.collected;
        if (!reduced || !entry.actor.root.visible) entry.actor.update(entry.item.collected ? 0 : step);
    }
}

export function updateSprings(springs: SpringEntry[], step: number, reduced: boolean) {
    for (const entry of springs) {
        if (entry.spring.at !== undefined && entry.spring.at !== entry.lastAt) {
            entry.lastAt = entry.spring.at;
            entry.actor.play('Squash', { once: true, restart: true, fade: 0.02 });
        } else if (!entry.actor.actions.get('Squash')?.isRunning()) entry.actor.play('Idle');
        entry.actor.update(reduced ? 0 : step);
    }
}

// Un point de contrôle s'allume dès que le joueur l'a atteint (ou dépassé).
export function updateCheckpoints(checkpoints: CheckpointEntry[], reachedX: number, step: number, reduced: boolean) {
    for (const entry of checkpoints) {
        const lit = entry.checkpoint.x <= reachedX;
        if (lit !== entry.lit) {
            entry.lit = lit;
            entry.actor.play(lit ? 'Lit' : 'Dim', { fade: 0.25 });
        }
        entry.actor.update(reduced ? 0 : step);
    }
}
