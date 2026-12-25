// The rider as its ghost shows it: every part that is seen, in the pose of the model, in one set of arrays, with the light
// that falls on it in the colour of its vertices.
import * as THREE from 'three/webgpu';
import { isMesh } from '../../../shared/meshes.ts';

export interface GhostBake {
    position: Float32Array;
    color: Float32Array;
    index: Uint16Array | Uint32Array;
}

const TINT = new THREE.Color('#c6eff7');
/** Only out while gliding. */
const WING = 'HandWing';
/** Where the light comes from. The ghost turns in the plane of the image only: its shading can stay. */
const LIGHT = new THREE.Vector3(0.35, 0.8, 0.5).normalize();
/** On a face turned away from the light. */
const SHADE = 0.62;

/** Drawn from back to front: they are translucent, and hide nothing of each other. */
export function bakeGhostRider(model: THREE.Object3D): GhostBake {
    model.updateMatrixWorld(true);
    const toModel = model.matrixWorld.clone().invert();
    const parts = visibleMeshes(model)
        .map((mesh) => bakePart(mesh, toModel))
        .sort((a, b) => a.depth - b.depth);
    const index: number[] = [];
    let vertices = 0;
    for (const part of parts) {
        for (const vertex of part.index) index.push(vertices + vertex);
        vertices += part.count;
    }
    return {
        position: new Float32Array(parts.flatMap(({ position }) => position)),
        color: new Float32Array(parts.flatMap(({ color }) => color)),
        index: vertices > 65535 ? new Uint32Array(index) : new Uint16Array(index),
    };
}

function visibleMeshes(object: THREE.Object3D): THREE.Mesh[] {
    if (!object.visible || object.name === WING) return [];
    const inside = object.children.flatMap(visibleMeshes);
    return isMesh(object) ? [object, ...inside] : inside;
}

function bakePart(mesh: THREE.Mesh, toModel: THREE.Matrix4) {
    const { geometry } = mesh,
        corners = geometry.getAttribute('position'),
        normals = geometry.getAttribute('normal'),
        { count } = corners;
    const matrix = toModel.clone().multiply(mesh.matrixWorld),
        turned = new THREE.Matrix3().getNormalMatrix(matrix);
    const tint = TINT.clone().multiplyScalar(lightness(mesh));
    const point = new THREE.Vector3(),
        normal = new THREE.Vector3();
    const position: number[] = [],
        color: number[] = [];
    let depth = 0;
    for (let i = 0; i < count; i++) {
        point.fromBufferAttribute(corners, i).applyMatrix4(matrix);
        position.push(point.x, point.y, point.z);
        depth += point.z / count;
        const lit = normal.fromBufferAttribute(normals, i).applyNormalMatrix(turned).dot(LIGHT);
        const shade = SHADE + (1 - SHADE) * Math.max(0, lit);
        for (const channel of tint) color.push(Math.min(1, channel * shade));
    }
    const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: count }, (_, i) => i);
    return { count, position, color, index, depth };
}

/** Keeps the coat, the face and the board apart, without their textures. */
function lightness({ material }: THREE.Mesh) {
    const [first] = [material].flat() as THREE.MeshStandardMaterial[];
    const { r, g, b } = first?.color ?? TINT;
    return 0.74 + 0.36 * Math.min(1, Math.sqrt(0.2126 * r + 0.7152 * g + 0.0722 * b));
}
