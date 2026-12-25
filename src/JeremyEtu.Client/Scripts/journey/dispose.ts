// Taken out of the scene, an object keeps its memory on the graphics card: three.js only frees it when it is told so, for
// each mesh, each geometry and each material.
import type { BufferGeometry, Material, Mesh, Object3D } from 'three/webgpu';
import { isMesh } from '../shared/meshes.ts';

/** What several objects wear: the models, and the materials made once for a whole level. Who made them frees them. */
const shared = new WeakSet<BufferGeometry | Material>();

export function share(...resources: (BufferGeometry | Material)[]) {
    for (const resource of resources) shared.add(resource);
}

/** What is made from a model wears its geometries and its materials. */
export function shareModel(model: Object3D) {
    model.traverse((node) => {
        if (isMesh(node)) share(node.geometry, ...[node.material].flat());
    });
}

/** The object leaves the scene, with all that it is the only one to wear. */
export function disposeObject(object: Object3D) {
    object.traverse((node) => {
        const { geometry, material } = node as Object3D & Partial<Pick<Mesh, 'geometry' | 'material'>>;
        node.dispatchEvent({ type: 'dispose' });
        for (const resource of [geometry, material].flat()) if (resource && !shared.has(resource)) resource.dispose();
    });
    object.removeFromParent();
}
