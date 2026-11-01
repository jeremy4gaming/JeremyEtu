import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { stylize } from '../Look.ts';
import { required } from '../../../shared/required.ts';
import type { Disposable, Gltf, PropActor } from './Types.ts';

// Un squelette de prop issu du fichier partagé : son propre clone, son mixeur, et seulement les clips qui s'y lient.
export function spawn(gltf: Gltf, name: string): PropActor | null {
    const source = gltf.scene.getObjectByName(name);
    if (!source) return null;
    const root = clone(source);
    stylize(root, { thickness: 0.012 });
    root.traverse((object) => {
        if ((object as THREE.Mesh).isMesh || (object as THREE.SkinnedMesh).isSkinnedMesh) {
            object.castShadow = true;
            object.receiveShadow = true;
            object.frustumCulled = false;
        }
    });
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const clip of gltf.animations) {
        // Only clips whose tracks bind inside this node are kept, so a shared file never warns.
        const bound = clip.tracks.some((track) => {
            const target = required(track.name.split('.')[0], 'track name');
            return root.getObjectByName(target) || target === root.name;
        });
        if (bound) actions.set(clip.name, mixer.clipAction(clip));
    }
    let current: THREE.AnimationAction | null = null;
    return {
        root,
        actions,
        play(clipName, { once = false, restart = false, fade = 0.1 } = {}) {
            const next = actions.get(clipName);
            if (!next) return;
            if (next === current && !restart) return;
            next.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
            next.clampWhenFinished = once;
            next.enabled = true;
            if (current && current !== next) current.crossFadeTo(next, fade, false);
            next.play();
            current = next;
        },
        update(dt) {
            mixer.update(dt);
        },
        dispose() {
            mixer.stopAllAction();
            mixer.uncacheRoot(root);
        },
    };
}

// Crée un prop et le garde dans `owned`, pour que le niveau le libère avec le reste.
export function spawnOwned(gltf: Gltf, name: string, owned: Disposable[]) {
    const actor = spawn(gltf, name);
    if (actor) owned.push(actor);
    return actor;
}

export const isMeshObject = (object: THREE.Object3D) => (object as THREE.Mesh).isMesh;

export function firstMesh(root: THREE.Object3D): THREE.Mesh | null {
    let found: THREE.Mesh | null = null;
    root.traverse((object) => {
        if (!found && isMeshObject(object)) found = object as THREE.Mesh;
    });
    return found;
}

// Maillages d'un prop statique : ils reçoivent toujours les ombres, et n'en projettent que si demandé.
export function shadowMeshes(root: THREE.Object3D, castShadow: boolean) {
    root.traverse((object) => {
        if (isMeshObject(object)) {
            object.castShadow = castShadow;
            object.receiveShadow = true;
        }
    });
}
