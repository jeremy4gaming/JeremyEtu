import type { DisposableMesh } from './types.ts';

export function disposeMesh(mesh: DisposableMesh) {
    if (mesh.children?.length) {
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
