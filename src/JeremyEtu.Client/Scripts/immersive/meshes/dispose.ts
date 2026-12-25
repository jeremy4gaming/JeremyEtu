import type * as THREE from 'three/webgpu';

type DisposableMaterial = THREE.Material & { map?: THREE.Texture | null };
type DisposableMesh = THREE.Object3D & {
    geometry?: THREE.BufferGeometry;
    material?: DisposableMaterial | DisposableMaterial[];
};

export function disposeMesh(mesh: DisposableMesh) {
    if (mesh.children.length) {
        for (const child of mesh.children) {
            disposeMesh(child);
        }
    }
    if (mesh.geometry) {
        mesh.geometry.dispose();
    }
    if (Array.isArray(mesh.material)) {
        for (const material of mesh.material) {
            material.map?.dispose();
            material.dispose();
        }
    } else if (mesh.material) {
        mesh.material.map?.dispose();
        mesh.material.dispose();
    }
}
