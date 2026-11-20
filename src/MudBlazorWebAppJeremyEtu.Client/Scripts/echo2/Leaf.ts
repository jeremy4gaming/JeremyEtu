// La feuille-chapeau de Brin, posée sur sa tête… ou tenue à deux mains en parachute pendant le plané.
// Dans le modèle, la feuille (et sa tige) est accrochée à l'os de la tête. Ici elle passe par un support : au repos le
// support ne change rien (la feuille suit la tête) ; en plané il la soulève un peu, bien à plat (sans suivre les
// hochements de la tête), et ses côtés retombent en dôme jusqu'à hauteur des joues : Brin (grosse tête, bras courts)
// ne peut pas tendre les mains au-dessus de sa tête, il tient donc les bords de la feuille de part et d'autre (Hero.ts).

import * as THREE from 'three/webgpu';

/** Hauteur dont la feuille est soulevée au-dessus de sa place sur la tête (unités du modèle). */
const LIFT = 0.06;
/** Feuille tenue : largeur (axe local z) et retombée des côtés en dôme (unités du modèle, au bord). */
const WIDTH = 0.95;
const DROOP = 0.62;
/** Marge autour de la tête (et des cheveux) que la feuille ne traverse jamais (unités de l'os de la tête). */
const CLEARANCE = 1.06;
/** Forme de la tête : ellipsoïde « carré » (exposant 4), plus fidèle à la chevelure en casque du modèle. */
const SQUARENESS = 4;

/** La tête et ses cheveux, dans le repère de l'os de la tête : centre et demi-axes de leur boîte au repos. */
function headShape(
    model: THREE.Object3D,
    head: THREE.Object3D
): { centre: THREE.Vector3; radii: THREE.Vector3 } | null {
    const mesh = model.getObjectByName('Rogue_Head');
    if (!(mesh instanceof THREE.Mesh)) return null;
    const toHead = new THREE.Matrix4().copy(head.matrixWorld).invert().multiply(mesh.matrixWorld);
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    const position = (mesh.geometry as THREE.BufferGeometry).getAttribute('position');
    for (let i = 0; i < position.count; i += 1)
        box.expandByPoint(p.fromBufferAttribute(position, i).applyMatrix4(toHead));
    return {
        centre: box.getCenter(new THREE.Vector3()),
        radii: box.getSize(new THREE.Vector3()).multiplyScalar(0.5 * CLEARANCE),
    };
}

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
    // Elle est centrée sur la tête (la coiffure du modèle n'est pas symétrique : raie sur le côté).
    model.updateMatrixWorld(true);
    const shapeOfHead = headShape(model, head);
    const headCentre = shapeOfHead
        ? shapeOfHead.centre.clone().applyMatrix4(head.matrixWorld).applyMatrix4(model.matrixWorld.clone().invert())
        : null;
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
    const heldPos = restPos.clone().add(new THREE.Vector3(0, LIFT, 0));
    if (headCentre) heldPos.x = headCentre.x;
    const leafHeld = new THREE.Matrix4().compose(heldPos, level, restScale);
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

    // Symétrie : la géométrie de la feuille est son propre miroir (z → −z). `mirror[i]` est le sommet jumeau de `i`.
    const mirror = new Int32Array(position.count);
    {
        const key = (x: number, y: number, z: number) =>
            `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
        const byKey = new Map<string, number>();
        for (let i = 0; i < position.count; i += 1) byKey.set(key(rest[i * 3]!, rest[i * 3 + 1]!, rest[i * 3 + 2]!), i);
        for (let i = 0; i < position.count; i += 1)
            mirror[i] = byKey.get(key(rest[i * 3]!, rest[i * 3 + 1]!, -rest[i * 3 + 2]!)) ?? i;
    }
    const pushed = new Float32Array(position.count); // ampleur de la poussée hors de la tête, par sommet

    const toHead = new THREE.Matrix4();
    const fromHead = new THREE.Matrix4();
    const v = new THREE.Vector3();

    /** Pousse le point (repère de la tête) hors de la tête s'il y est entré : la feuille se pose dessus. */
    const clear = (point: THREE.Vector3) => {
        if (!shapeOfHead) return;
        const { centre, radii } = shapeOfHead;
        const dx = (point.x - centre.x) / radii.x;
        const dy = (point.y - centre.y) / radii.y;
        const dz = (point.z - centre.z) / radii.z;
        const inside = Math.abs(dx) ** SQUARENESS + Math.abs(dy) ** SQUARENESS + Math.abs(dz) ** SQUARENESS;
        if (inside >= 1 || inside === 0) return;
        const k = inside ** (-1 / SQUARENESS);
        point.set(centre.x + dx * k * radii.x, centre.y + dy * k * radii.y, centre.z + dz * k * radii.z);
    };

    /**
     * Côtés qui retombent en dôme, largeur réduite, et jamais à travers la tête. La coiffure n'étant pas symétrique,
     * chaque sommet et son jumeau prennent la plus forte des deux poussées (en miroir) : la feuille reste symétrique.
     */
    const reshape = (open: number) => {
        if (open === 0 && shape === 0) return;
        shape = open;
        const array = position.array as Float32Array;
        if (open > 0) {
            toHead.copy(head.matrixWorld).invert().multiply(leaf.matrixWorld);
            fromHead.copy(toHead).invert();
        }
        for (let i = 0; i < array.length; i += 3) {
            const z = rest[i + 2]!;
            const side = Math.min(1, Math.abs(z) / halfWidth);
            const bx = rest[i]!;
            const by = rest[i + 1]! - open * DROOP * side ** 1.6;
            const bz = z * (1 + (WIDTH - 1) * open);
            v.set(bx, by, bz);
            if (open > 0) {
                v.applyMatrix4(toHead);
                clear(v);
                v.applyMatrix4(fromHead);
            }
            if (mirror[i / 3] === i / 3) v.z = bz; // sur l'axe de la feuille : y reste
            array[i] = v.x;
            array[i + 1] = v.y;
            array[i + 2] = v.z;
            pushed[i / 3] = Math.hypot(v.x - bx, v.y - by, v.z - bz);
        }
        if (open > 0) {
            for (let i = 0; i < position.count; i += 1) {
                const j = mirror[i]!;
                if (j === i || pushed[j]! <= pushed[i]!) continue;
                array[i * 3] = array[j * 3]!;
                array[i * 3 + 1] = array[j * 3 + 1]!;
                array[i * 3 + 2] = -array[j * 3 + 2]!;
            }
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
    const toModel = new THREE.Matrix4();
    const axis = new THREE.Vector3();
    const across = new THREE.Vector3();
    const levelAcross = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const pivot = new THREE.Vector3();
    const unroll = new THREE.Quaternion();
    const turn = new THREE.Matrix4();
    const around = new THREE.Matrix4();
    // Temporaires réutilisés à chaque image (aucune allocation).
    const along = new THREE.Vector3();
    const bodyTurn = new THREE.Quaternion();
    const unrollWorld = new THREE.Quaternion();
    const back = new THREE.Matrix4();
    const headInverse = new THREE.Matrix4();
    const grips = { l: new THREE.Vector3(), r: new THREE.Vector3() };

    /**
     * Annule le roulis de la feuille par rapport au corps : elle suit les hochements et les rotations de la tête, mais
     * ne penche jamais d'un côté (sur la tête comme en s'ouvrant ou en se refermant), ses deux moitiés restent égales.
     */
    const unrollLeaf = () => {
        toModel.copy(model.matrixWorld).invert().multiply(leaf.matrixWorld);
        axis.set(1, 0, 0).transformDirection(toModel); // axe de la feuille (base → pointe)
        across.set(0, 0, 1).transformDirection(toModel); // largeur de la feuille
        levelAcross.crossVectors(axis, up);
        if (levelAcross.lengthSq() < 1e-6) return; // feuille verticale : pas de roulis défini
        levelAcross.normalize();
        if (levelAcross.dot(across) < 0) levelAcross.negate();
        across.sub(along.copy(axis).multiplyScalar(across.dot(axis))).normalize();
        unroll.setFromUnitVectors(across, levelAcross);
        // Rotation autour de la base de la feuille, ramenée au repère du support (enfant de la tête).
        pivot.setFromMatrixPosition(leaf.matrixWorld);
        model.getWorldQuaternion(bodyTurn);
        unrollWorld.copy(unroll).premultiply(bodyTurn);
        unrollWorld.multiply(bodyTurn.invert());
        around
            .makeTranslation(pivot.x, pivot.y, pivot.z)
            .multiply(turn.makeRotationFromQuaternion(unrollWorld))
            .multiply(back.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
        rig.updateMatrixWorld(true);
        const rigWorld = around.multiply(rig.matrixWorld);
        rigWorld
            .premultiply(headInverse.copy(head.matrixWorld).invert())
            .decompose(rig.position, rig.quaternion, scale);
        rig.updateMatrixWorld(true);
    };

    return {
        update(open) {
            if (open <= 0.001) {
                rig.position.set(0, 0, 0);
                rig.quaternion.identity();
            } else {
                // Repère du support pour que la feuille soit à sa place « tenue » quel que soit le mouvement de la tête.
                target.copy(head.matrixWorld).invert().multiply(model.matrixWorld).multiply(held);
                target.decompose(pos, quat, scale);
                rig.position.copy(pos).multiplyScalar(open);
                rig.quaternion.copy(identity).slerp(quat, open);
            }
            rig.updateMatrixWorld(true);
            unrollLeaf();
            reshape(open > 0.001 ? open : 0);
        },
        grip(side) {
            const i = side === 'l' ? edgeIndex.l : edgeIndex.r;
            return grips[side].fromBufferAttribute(position, i).applyMatrix4(leaf.matrixWorld);
        },
    };
}
