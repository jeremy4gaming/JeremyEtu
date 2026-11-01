import type * as THREE from 'three/webgpu';

export function requiredNode(root: THREE.Object3D, name: string) {
    const node = root.getObjectByName(name);
    if (!node) throw new Error(`Journey scenery asset ${name} is missing`);
    return node;
}
