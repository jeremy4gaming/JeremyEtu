// Cinématique inverse : orienter un os vers une direction, et une chaîne à deux os (bras, jambe) dont le bout doit
// atteindre un point, l'articulation du milieu (coude, genou) pliée du côté d'un « pôle ».

import * as THREE from 'three/webgpu';

// Temporaires de module : aucune allocation à chaque image.
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const s = new THREE.Vector3();
const e = new THREE.Vector3();
const h = new THREE.Vector3();
const dir = new THREE.Vector3();
const bend = new THREE.Vector3();
const side = new THREE.Vector3();
const joint = new THREE.Vector3();
const jointNow = new THREE.Vector3();
const turn = new THREE.Quaternion();
const world = new THREE.Quaternion();
const parent = new THREE.Quaternion();

/** Oriente `bone` pour que le segment vers `child` pointe vers `to` (direction dans le monde), avec le poids `weight`. */
export function aim(bone: THREE.Object3D, child: THREE.Object3D, to: THREE.Vector3, weight: number): void {
    bone.getWorldPosition(a);
    const from = child.getWorldPosition(b).sub(a).normalize();
    const target = c.copy(from).lerp(to, weight).normalize();
    turn.setFromUnitVectors(from, target);
    bone.getWorldQuaternion(world);
    if (bone.parent) bone.parent.getWorldQuaternion(parent);
    else parent.identity();
    bone.quaternion.copy(parent.invert().multiply(turn.multiply(world)));
    bone.updateMatrixWorld(true);
}

/**
 * Chaîne à deux os : `upper` (épaule, hanche) → `lower` (coude, genou) → `end` (main, pied). Place l'articulation du
 * milieu pour que `end` tombe sur `target` (monde), pliée vers `pole` (direction dans le monde). Hors de portée, la
 * chaîne se tend vers la cible.
 */
export function twoBone(
    upper: THREE.Object3D,
    lower: THREE.Object3D,
    end: THREE.Object3D,
    target: THREE.Vector3,
    pole: THREE.Vector3,
    weight: number
): void {
    upper.getWorldPosition(s);
    lower.getWorldPosition(e);
    end.getWorldPosition(h);
    const la = s.distanceTo(e);
    const lb = e.distanceTo(h);
    dir.copy(target).sub(s);
    const d = Math.min(Math.max(dir.length(), Math.abs(la - lb) + 1e-4), la + lb - 1e-4);
    dir.normalize();
    bend.copy(pole).sub(side.copy(dir).multiplyScalar(pole.dot(dir)));
    if (bend.lengthSq() < 1e-10) bend.set(0, 1, 0).sub(side.copy(dir).multiplyScalar(dir.y));
    bend.normalize();
    const cos = (la * la + d * d - lb * lb) / (2 * la * d);
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    joint
        .copy(s)
        .addScaledVector(dir, la * cos)
        .addScaledVector(bend, la * sin);
    aim(upper, lower, joint.sub(s).normalize(), weight);
    lower.getWorldPosition(jointNow);
    const goal = s.addScaledVector(dir, d); // cible ramenée à portée
    aim(lower, end, goal.sub(jointNow).normalize(), weight);
}
