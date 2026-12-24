// The surfaces of the model that have a colour of their own. The others, and all the textures, stay shared by the riders.
import type * as THREE from 'three/webgpu';
import { requiredNode } from '../../shared/meshes.ts';
import { BOARD_SHADE, SCARF_GLOW } from './rig.ts';
import { isMesh, type OwnedMesh } from './shared.ts';

function ownMaterials(root: THREE.Object3D) {
    const materials: OwnedMesh['material'][] = [];
    root.traverse((object) => {
        if (!isMesh(object)) return;
        object.material = object.material.clone();
        object.material.userData['sharedJourneyAsset'] = false;
        object.userData['ownedMaterial'] = true;
        materials.push(object.material);
    });
    return materials;
}

/** Darker than in the model, to stand out of the sand. */
export function shadeDeck(group: THREE.Object3D) {
    const materials = ownMaterials(requiredNode(group, 'Sandboard'));
    for (const { color } of materials) color.multiplyScalar(BOARD_SHADE);
    return materials;
}

export function tintScarf(scarf: THREE.Object3D, accent: THREE.Color) {
    const materials = ownMaterials(scarf);
    for (const { color, emissive } of materials) {
        color.multiply(accent);
        emissive.copy(color).multiplyScalar(SCARF_GLOW);
    }
    return materials;
}

/** Folded, with a sail of pale cream: never the amber of the scenery, which one cannot use. */
export function prepareWing(wing: THREE.Object3D) {
    wing.visible = false;
    for (const { color } of ownMaterials(requiredNode(wing, 'HandWingCanopy'))) color.setRGB(0.97, 0.92, 0.82);
}
