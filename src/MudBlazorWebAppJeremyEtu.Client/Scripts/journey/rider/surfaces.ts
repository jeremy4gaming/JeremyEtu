import type * as THREE from 'three/webgpu';
import { findNamed, isMesh, type OwnedMesh } from './shared.ts';
import { SCARF_GLOW } from './rig.ts';

// Clone only the surfaces whose colors change: the coat reads against pale
// terrain, while the darker deck separates the rider from the sand below.
// Other authored meshes (including the board's brass inlays) stay shared.
export function tintSurface(mesh: OwnedMesh, color: THREE.Color) {
    mesh.material = mesh.material.clone();
    mesh.material.userData['sharedJourneyAsset'] = false;
    mesh.material.color.multiply(color);
    mesh.userData['ownedMaterial'] = true;
}

export function shadeSurface(root: THREE.Object3D, name: string, shade: number) {
    const mesh = findNamed(root, name);
    if (!mesh || !isMesh(mesh)) return null;
    mesh.material = mesh.material.clone();
    mesh.material.userData['sharedJourneyAsset'] = false;
    mesh.material.color.multiplyScalar(shade);
    mesh.userData['ownedMaterial'] = true;
    return mesh;
}

// Preserve the authored scarf atlas and accent, independently per player.
export function tintScarf(scarf: THREE.Object3D | undefined, tint: THREE.Color): OwnedMesh[] {
    const scarfMeshes: OwnedMesh[] = [];
    scarf?.traverse((mesh) => {
        if (!isMesh(mesh)) return;
        tintSurface(mesh, tint);
        mesh.material.emissive?.copy(mesh.material.color).multiplyScalar(SCARF_GLOW);
        scarfMeshes.push(mesh);
    });
    return scarfMeshes;
}

// Hand wing: shares the woven-cloth texture but reads as a pale cream sail
// (interactive, never amber). One owned material per rider, made once here.
export function prepareWing(wing: THREE.Object3D | undefined) {
    if (!wing) return;
    wing.visible = false;
    const canopy = wing.getObjectByName('HandWingCanopy');
    if (canopy && isMesh(canopy)) {
        canopy.material = canopy.material.clone();
        canopy.material.userData['sharedJourneyAsset'] = false;
        canopy.material.color.setRGB(0.97, 0.92, 0.82);
        canopy.userData['ownedMaterial'] = true;
    }
}
