// La feuille-chapeau de Brin, posée sur sa tête… ou tenue à deux mains en parachute pendant le plané.
// Dans le modèle, la feuille (et sa tige) est accrochée à l'os de la tête. Ici elle passe par un support : au repos le
// support ne change rien (la feuille suit la tête) ; en plané il la soulève un peu, bien à plat (sans suivre les
// hochements de la tête), et ses côtés retombent en dôme jusqu'à hauteur des joues : Brin (grosse tête, bras courts)
// ne peut pas tendre les mains au-dessus de sa tête, il tient donc les bords de la feuille de part et d'autre (Hero.ts).

import * as THREE from 'three';

/** Hauteur dont la feuille est soulevée au-dessus de sa place sur la tête (unités du modèle). */
const LIFT = 0.06;
/** Feuille tenue : largeur (axe local z) et retombée des côtés en dôme (unités du modèle, au bord). */
const WIDTH = 0.95;
const DROOP = 0.62;

export interface HeldLeaf {
    /** `open` : 0 sur la tête, 1 tenue au-dessus. À appeler après l'animation (matrices du squelette à jour). */
    update(open: number): void;
    /** Point du bord de la feuille que tient la main gauche (`l`) ou droite (`r`), dans le monde. */
    grip(side: 'l' | 'r'): THREE.Vector3;
}

export function createHeldLeaf(model: THREE.Object3D): HeldLeaf | null {
    const head = model.getObjectByName('head');
    const leaf = model.getObjectByName('chapeau');
    if (!head || !(leaf instanceof THREE.Mesh)) return null;
    const stem = model.getObjectByName('petiole');

    // Le support, accroché à la tête, sans transformation au repos.
    const rig = new THREE.Group();
    head.add(rig);
    rig.add(leaf);
    if (stem) rig.add(stem);
    const geometry = leaf.geometry as THREE.BufferGeometry;
    const rest = Float32Array.from(geometry.getAttribute('position').array as Float32Array);
    let shape = 0; // forme appliquée à la géométrie (0 : chapeau, 1 : parachute)

    // Feuille tenue, dans le repère du modèle : à sa place de repos soulevée de LIFT, et parfaitement de niveau
    // (tournée seulement selon le regard de Brin, sans pencher d'un côté) : les deux bords retombent pareil.
    model.updateMatrixWorld(true);
    const leafRest = new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(leaf.matrixWorld);
    const restPos = new THREE.Vector3();
    const restQuat = new THREE.Quaternion();
    const restScale = new THREE.Vector3();
    leafRest.decompose(restPos, restQuat, restScale);
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(restQuat); // l'axe de la feuille (base → pointe)
    const level = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        Math.atan2(-forward.z, forward.x)
    );
    const leafHeld = new THREE.Matrix4().compose(restPos.clone().add(new THREE.Vector3(0, LIFT, 0)), level, restScale);
    // Le support porte la feuille : support = feuille tenue × inverse(place de la feuille dans le support).
    const held = leafHeld.multiply(leaf.matrix.clone().invert());

    // Bords de la feuille (sommets les plus à gauche et à droite) : la largeur est l'axe z local de la feuille,
    // et son +z est du côté droit de Brin.
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const edgeIndex = { l: 0, r: 0 };
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < position.count; i += 1) {
        const z = position.getZ(i);
        if (z < minZ) {
            minZ = z;
            edgeIndex.l = i;
        }
        if (z > maxZ) {
            maxZ = z;
            edgeIndex.r = i;
        }
    }

    const halfWidth = Math.max(Math.abs(minZ), Math.abs(maxZ), 1e-3);

    /** Côtés qui retombent en dôme et largeur réduite, d'autant plus que `open` est grand. */
    const reshape = (open: number) => {
        if (Math.abs(open - shape) < 1e-4) return;
        shape = open;
        const array = position.array as Float32Array;
        for (let i = 0; i < array.length; i += 3) {
            const z = rest[i + 2]!;
            const side = Math.min(1, Math.abs(z) / halfWidth);
            array[i + 1] = rest[i + 1]! - open * DROOP * side ** 1.6;
            array[i + 2] = z * (1 + (WIDTH - 1) * open);
        }
        position.needsUpdate = true;
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
    };

    const target = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const identity = new THREE.Quaternion();

    return {
        update(open) {
            reshape(open > 0.001 ? open : 0);
            if (open <= 0.001) {
                rig.position.set(0, 0, 0);
                rig.quaternion.identity();
                return;
            }
            // Repère du support pour que la feuille soit à sa place « tenue » quel que soit le mouvement de la tête.
            target.copy(head.matrixWorld).invert().multiply(model.matrixWorld).multiply(held);
            target.decompose(pos, quat, scale);
            rig.position.copy(pos).multiplyScalar(open);
            rig.quaternion.copy(identity).slerp(quat, open);
            rig.updateMatrixWorld(true);
        },
        grip(side) {
            const i = side === 'l' ? edgeIndex.l : edgeIndex.r;
            return new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(leaf.matrixWorld);
        },
    };
}
