import * as THREE from 'three/webgpu';
import { createCosmetics } from './rider/cosmetics.ts';
import { createRigPose, findRigParts } from './rider/pose.ts';
import { prepareWing, shadeDeck, tintScarf } from './rider/surfaces.ts';

export type Rider = ReturnType<typeof createRider>;

/** A copy of the model with its own joints; the geometry and the textures stay shared by all the riders. */
export function createRider(accentColor: THREE.ColorRepresentation, template: THREE.Object3D) {
    const group = template.clone(true);
    const parts = findRigParts(group);
    const deck = shadeDeck(group);
    const scarf = tintScarf(parts.scarf, new THREE.Color(accentColor));
    prepareWing(parts.wing);
    const { applyPose, ...hooks } = createRigPose(parts);
    const setCosmetics = createCosmetics(group, parts.wing, scarf, deck);
    applyPose();
    return Object.assign(group, { userData: { ...group.userData, ...hooks, setCosmetics } });
}
