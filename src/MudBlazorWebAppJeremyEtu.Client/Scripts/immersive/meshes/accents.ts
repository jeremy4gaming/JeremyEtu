import * as THREE from 'three/webgpu';

export function addBigCoinGlow(mesh: THREE.Object3D, object: { width: number }, color: THREE.ColorRepresentation) {
    const ring = new THREE.Mesh(
        new THREE.TorusGeometry(object.width * 0.58, 0.045, 10, 40),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = Math.PI / 2;
    mesh.add(ring);
}

export function addBlockDepth(
    mesh: THREE.Object3D,
    object: { width: number; height: number },
    color: THREE.Color,
    profile: { accent: string }
) {
    const top = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.08, object.width - 0.08), 0.1, 1.24),
        new THREE.MeshBasicMaterial({
            color: new THREE.Color(profile.accent).lerp(color, 0.35),
            transparent: true,
            opacity: 0.42,
        })
    );
    top.position.y = object.height / 2 + 0.055;

    const side = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.08, object.width - 0.12), Math.max(0.08, object.height * 0.28), 1.28),
        new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.58), transparent: true, opacity: 0.46 })
    );
    side.position.y = -object.height * 0.34;
    side.position.z = 0.04;
    mesh.add(side, top);
}

export function createSpikeGeometry(width: number, height: number) {
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    const halfDepth = 0.58;
    const vertices = new Float32Array([
        -halfWidth,
        -halfHeight,
        halfDepth,
        halfWidth,
        -halfHeight,
        halfDepth,
        0,
        halfHeight,
        halfDepth,
        -halfWidth,
        -halfHeight,
        -halfDepth,
        halfWidth,
        -halfHeight,
        -halfDepth,
        0,
        halfHeight,
        -halfDepth,
    ]);
    const indices = [0, 1, 2, 5, 4, 3, 0, 3, 4, 0, 4, 1, 1, 4, 5, 1, 5, 2, 2, 5, 3, 2, 3, 0];

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

export function addSpikeFace(mesh: THREE.Object3D, object: { width: number; height: number }, color: THREE.Color) {
    const face = new THREE.Mesh(
        createSpikeGeometry(object.width * 0.68, object.height * 0.68),
        new THREE.MeshBasicMaterial({
            color: color.clone().lerp(new THREE.Color(0xffffff), 0.38),
            transparent: true,
            opacity: 0.34,
        })
    );
    face.position.set(0, -object.height * 0.04, 0.61);
    const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(createSpikeGeometry(object.width * 1.01, object.height * 1.01)),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22 })
    );
    edge.position.z = 0.02;
    mesh.add(face);
    mesh.add(edge);
}

export function addObjectAccent(
    mesh: THREE.Object3D,
    object: { width: number; height: number },
    color: THREE.ColorRepresentation,
    profile: { accent: string }
) {
    if (object.height > 1.1) {
        const edge = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(0.08, object.width - 0.18), 0.08, 1.26),
            new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.accent), transparent: true, opacity: 0.36 })
        );
        edge.position.y = object.height / 2 - 0.08;
        mesh.add(edge);
    }

    const inset = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.08, object.width * 0.82), Math.max(0.06, object.height * 0.16), 1.28),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2 })
    );
    inset.position.y = -object.height * 0.18;
    mesh.add(inset);
}

export function addHazardGlow(
    mesh: THREE.Object3D,
    object: { width: number; height: number },
    color: THREE.ColorRepresentation
) {
    const glow = new THREE.Mesh(
        new THREE.CircleGeometry(Math.max(object.width, object.height) * 0.52, 24),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false })
    );
    glow.position.z = -0.72;
    mesh.add(glow);
}
