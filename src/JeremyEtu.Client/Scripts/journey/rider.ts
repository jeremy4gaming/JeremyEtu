import type * as THREE from 'three/webgpu';
import { createCosmetics } from './rider/cosmetics.ts';
import { createRigPose, findRigParts } from './rider/pose.ts';
import { prepareWing, shadeDeck, tintScarf } from './rider/surfaces.ts';

export type Rider = ReturnType<typeof createRider>;

/** A copy of the model with its own joints; the geometry and the textures stay shared by all the riders. */
export function createRider(template: THREE.Object3D, scarfColor?: THREE.ColorRepresentation) {
    const group = template.clone(true);
    const parts = findRigParts(group);
    const deck = shadeDeck(group);
    const scarf = tintScarf(parts.scarf, scarfColor);
    prepareWing(parts.wing);
    const { applyPose, ...hooks } = createRigPose(group, parts);
    const setCosmetics = createCosmetics(group, parts.wing, scarf, deck);
    applyPose();
    return Object.assign(group, { userData: { ...group.userData, ...hooks, setCosmetics } });
}
