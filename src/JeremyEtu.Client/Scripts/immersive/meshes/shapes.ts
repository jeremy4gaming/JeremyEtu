// Shared geometries: rounded blocks, vertex gradients and merging, so that a detailed object costs one or two draw
// calls.
import * as THREE from 'three/webgpu';

export function roundedRect(width: number, height: number, radius: number) {
    const x = width / 2;
    const y = height / 2;
    const r = Math.min(radius, x, y);
    const shape = new THREE.Shape();
    shape.moveTo(-x + r, -y);
    shape.lineTo(x - r, -y);
    shape.quadraticCurveTo(x, -y, x, -y + r);
    shape.lineTo(x, y - r);
    shape.quadraticCurveTo(x, y, x - r, y);
    shape.lineTo(-x + r, y);
    shape.quadraticCurveTo(-x, y, -x, y - r);
    shape.lineTo(-x, -y + r);
    shape.quadraticCurveTo(-x, -y, -x + r, -y);
    return shape;
}

/** Extrudes a shape around z = 0, its bevel included in the depth. */
export function extruded(shape: THREE.Shape, depth: number, bevel: number, curveSegments = 4) {
    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.01, depth - bevel * 2),
        bevelEnabled: bevel > 0,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelOffset: -bevel,
        bevelSegments: 2,
        curveSegments,
    });
    geometry.translate(0, 0, -depth / 2 + bevel);
    return geometry;
}

export function roundedBox(width: number, height: number, depth: number, radius: number) {
    const corner = Math.min(radius, width / 2, height / 2);
    return extruded(roundedRect(width, height, corner), depth, Math.min(corner, depth / 2) * 0.5);
}

type ColorAt = (x: number, y: number, z: number) => THREE.Color;

/** Gives every vertex a colour; the result is not indexed, ready to be merged. */
export function painted(source: THREE.BufferGeometry, colorAt: ColorAt) {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) {
        source.dispose();
    }
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    for (let index = 0; index < position.count; index += 1) {
        colorAt(position.getX(index), position.getY(index), position.getZ(index)).toArray(colors, index * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
}

export function plain(source: THREE.BufferGeometry, color: THREE.Color) {
    return painted(source, () => color);
}

export function gradient(source: THREE.BufferGeometry, bottom: THREE.Color, top: THREE.Color) {
    source.computeBoundingBox();
    const box = source.boundingBox ?? new THREE.Box3();
    const span = Math.max(box.max.y - box.min.y, 0.001);
    const mixed = new THREE.Color();
    const low = box.min.y;
    return painted(source, (_x, y) => mixed.lerpColors(bottom, top, (y - low) / span));
}

/** Faceted look: every triangle gets its own normal. */
export function faceted(source: THREE.BufferGeometry) {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) {
        source.dispose();
    }
    geometry.computeVertexNormals();
    return geometry;
}

/** Joins painted geometries in one and frees them. */
export function merged(parts: THREE.BufferGeometry[]) {
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
        const arrays = parts.map((part) => part.getAttribute(name).array);
        const values = new Float32Array(arrays.reduce((total, array) => total + array.length, 0));
        let offset = 0;
        for (const array of arrays) {
            values.set(array, offset);
            offset += array.length;
        }
        geometry.setAttribute(name, new THREE.BufferAttribute(values, 3));
    }
    for (const part of parts) {
        part.dispose();
    }
    return geometry;
}

export function solid(parts: THREE.BufferGeometry[], options: THREE.MeshStandardMaterialParameters = {}) {
    const mesh = new THREE.Mesh(
        merged(parts),
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, ...options })
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
}

export function glowing(parts: THREE.BufferGeometry[]) {
    return new THREE.Mesh(merged(parts), new THREE.MeshBasicMaterial({ vertexColors: true }));
}

/** Soft light around an object: a disc that fades to black, added to what is behind. */
export function halo(radius: number, color: THREE.Color, strength: number) {
    const geometry = new THREE.CircleGeometry(radius, 28);
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    color.clone().multiplyScalar(strength).toArray(colors, 0);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        })
    );
    mesh.position.z = -0.9;
    return mesh;
}
