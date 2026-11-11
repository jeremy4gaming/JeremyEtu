import * as THREE from 'three/webgpu';

export function createLineMesh(
    startX: number,
    endX: number,
    y: number,
    color: THREE.ColorRepresentation,
    opacity: number,
    z = -2.6
) {
    const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(startX, y, z),
        new THREE.Vector3(endX, y, z),
    ]);
    return new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}
