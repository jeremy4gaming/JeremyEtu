import * as THREE from 'three/webgpu';
import { BOARD_SHADE } from './rider/rig.ts';
import { createRigPose, findRigParts } from './rider/pose.ts';
import { createCosmetics } from './rider/cosmetics.ts';
import { prepareWing, shadeSurface, tintScarf } from './rider/surfaces.ts';

export type { CosmeticsInput, OwnedMesh, Rgb } from './rider/shared.ts';

// Clone the authored GLB hierarchy so each traveler keeps independent animation
// pivots; GPU buffers and PBR textures remain shared across all instances.
export function createRider(accentColor: THREE.ColorRepresentation, template: THREE.Object3D): THREE.Object3D {
    const group = template.clone(true);
    const parts = findRigParts(group);
    const tint = new THREE.Color(accentColor);
    // Only the deck is darkened. The generator merges meshes by (parent, material),
    // so 'Sandboard upper deck' is part of the 'Sandboard' mesh. The old
    // 'Fitted travel coat' shade never applied (GLTFLoader names it
    // 'Fitted_travel_coat'); it stays at 1.0 so the default look does not change.
    const deck = shadeSurface(group, 'Sandboard', BOARD_SHADE);
    const scarfMeshes = tintScarf(parts.scarf, tint);
    prepareWing(parts.wing);
    const pose = createRigPose(parts);
    // R2 contract hooks and the R3 cosmetics setter (local rider only, see cosmetics.ts).
    group.userData['animate'] = pose.animate;
    group.userData['setWing'] = pose.setWing;
    group.userData['setGrab'] = pose.setGrab;
    group.userData['setTrick'] = pose.setTrick;
    group.userData['setCosmetics'] = createCosmetics(group, parts.wing, scarfMeshes, deck);
    pose.applyPose();
    return group;
}
