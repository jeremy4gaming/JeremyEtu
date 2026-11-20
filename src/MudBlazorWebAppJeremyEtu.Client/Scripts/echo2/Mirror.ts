// Pose en miroir : rend la pose du squelette symétrique gauche-droite, par-dessus l'animation (comme le « miroir de
// pose » d'un logiciel d'animation). Aucune animation du pack n'est symétrique sur tout le corps (bassin tourné, une
// jambe en avant…) : en plané, vu de dos, Brin paraissait de travers.
//
// Le squelette au repos est symétrique (plan médian X = 0 du modèle). Pour chaque os, on prend sa rotation par rapport
// au repos, exprimée dans le repère du modèle, et on la moyenne avec le reflet de celle de son jumeau (l'os de l'autre
// côté ; pour un os du milieu, lui-même) : les os du milieu ne gardent que la flexion avant-arrière, chaque paire
// d'os gauche-droite bouge en miroir. Le bassin est aussi ramené sur le plan médian.

import * as THREE from 'three/webgpu';

export interface MirrorPose {
    /** `weight` : 0 laisse l'animation telle quelle, 1 la rend parfaitement symétrique. Après `mixer.update`. */
    apply(weight: number): void;
    /**
     * Rend aux os leur valeur d'avant `apply`. À appeler avant `mixer.update` : le mélangeur ne réécrit que les os que
     * l'animation anime, les autres garderaient sinon la correction après le plané.
     */
    restore(): void;
}

/** Reflet d'une rotation par le plan X = 0 : M·R·M avec M = diag(−1, 1, 1) (écrit dans `out`). */
function reflect(q: THREE.Quaternion, out: THREE.Quaternion): THREE.Quaternion {
    return out.set(q.x, -q.y, -q.z, q.w);
}

/** Temporaires de module (aucune allocation à chaque image). */
const toBone = new THREE.Matrix4();
const mirrored = new THREE.Quaternion();
const blended = new THREE.Quaternion();

export function createMirrorPose(model: THREE.Object3D): MirrorPose {
    // Os dans l'ordre de la hiérarchie (parents d'abord), avec leur orientation de repos dans le repère du modèle.
    const bones: THREE.Bone[] = [];
    model.traverse((o) => {
        if (o instanceof THREE.Bone) bones.push(o);
    });
    model.updateMatrixWorld(true);
    const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const modelQuat = (o: THREE.Object3D, out: THREE.Quaternion) =>
        out.setFromRotationMatrix(toBone.multiplyMatrices(toModel, o.matrixWorld));
    const rest = new Map(bones.map((b) => [b, modelQuat(b, new THREE.Quaternion())]));
    const restInverse = new Map(bones.map((b) => [b, rest.get(b)!.clone().invert()]));
    // Jumeau : « upperarml » ↔ « upperarmr » (le chargeur glTF retire le point de « upperarm.l »).
    const byName = new Map(bones.map((b) => [b.name, b]));
    const twin = new Map(
        bones.map((b) => {
            const stem = b.name.slice(0, -1);
            const side = b.name.slice(-1);
            const other = side === 'l' ? byName.get(`${stem}r`) : side === 'r' ? byName.get(`${stem}l`) : undefined;
            return [b, other ?? b];
        })
    );
    const central = new Set(bones.filter((b) => twin.get(b) === b));

    const animated = new Map(bones.map((b) => [b, new THREE.Quaternion()]));
    const delta = new Map(bones.map((b) => [b, new THREE.Quaternion()]));
    const target = new THREE.Quaternion();
    const parentQuat = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const parentInverse = new THREE.Matrix4();
    const saved = bones.map((b) => ({ quaternion: b.quaternion.clone(), position: b.position.clone() }));
    let dirty = false;

    return {
        apply(weight) {
            if (weight <= 0.001) return;
            for (let i = 0; i < bones.length; i += 1) {
                saved[i]!.quaternion.copy(bones[i]!.quaternion);
                saved[i]!.position.copy(bones[i]!.position);
            }
            dirty = true;
            model.updateMatrixWorld(true);
            toModel.copy(model.matrixWorld).invert();
            // Pose de l'animation : orientation de chaque os, et sa rotation par rapport au repos (repère du modèle).
            for (const b of bones) {
                modelQuat(b, animated.get(b)!);
                delta.get(b)!.copy(animated.get(b)!).multiply(restInverse.get(b)!);
            }
            // Parents d'abord : chaque os est reposé dans le repère de son parent déjà rendu symétrique.
            for (const b of bones) {
                const own = delta.get(b)!;
                reflect(delta.get(twin.get(b)!)!, mirrored);
                if (own.dot(mirrored) < 0) mirrored.set(-mirrored.x, -mirrored.y, -mirrored.z, -mirrored.w);
                target.copy(own).slerp(mirrored, 0.5).multiply(rest.get(b)!);
                target.copy(blended.copy(animated.get(b)!).slerp(target, weight));
                const parent = b.parent!;
                modelQuat(parent, parentQuat);
                b.quaternion.copy(parentQuat.invert().multiply(target));
                if (central.has(b)) {
                    // Os du milieu : ramené sur le plan médian (le bassin se décale parfois de côté).
                    b.updateMatrixWorld(true);
                    position.setFromMatrixPosition(b.matrixWorld).applyMatrix4(toModel);
                    position.x *= 1 - weight;
                    parentInverse.multiplyMatrices(toModel, parent.matrixWorld).invert();
                    b.position.copy(position.applyMatrix4(parentInverse));
                }
                b.updateMatrixWorld(true);
            }
        },
        restore() {
            if (!dirty) return;
            dirty = false;
            for (let i = 0; i < bones.length; i += 1) {
                bones[i]!.quaternion.copy(saved[i]!.quaternion);
                bones[i]!.position.copy(saved[i]!.position);
            }
        },
    };
}
