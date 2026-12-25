// What a mesh draws: where its instances are and how big, or how many quads.
import { Matrix4, Quaternion, Vector3, type InstancedMesh, type Mesh } from 'three/webgpu';

export const instancesIn = (matrices: ArrayLike<number>, count = matrices.length / 16) =>
    Array.from({ length: count }, (_, index) => {
        const position = new Vector3(),
            scale = new Vector3();
        new Matrix4().fromArray(matrices, index * 16).decompose(position, new Quaternion(), scale);
        return { position, scale };
    });

/** In the world. */
export const instancesOf = ({ instanceMatrix, count, position: anchor }: InstancedMesh) =>
    instancesIn(instanceMatrix.array, count).map(({ position, scale }) => ({ position: position.add(anchor), scale }));

/** How many quads a pool draws: two triangles each. */
export const quadsOf = ({ mesh }: { mesh: Mesh }) => mesh.geometry.drawRange.count / 6;
