import type { Mesh, Object3D } from 'three/webgpu';

/** The flag that three.js sets on its meshes. */
export const isMesh = (object: Object3D): object is Mesh => 'isMesh' in object;

/** A node that the model is sure to have: its name is the one that Blender gave it. */
export function requiredNode(root: Object3D, name: string) {
    const node = root.getObjectByName(name);
    if (!node) throw new Error(`${name} is missing from the model`);
    return node;
}
