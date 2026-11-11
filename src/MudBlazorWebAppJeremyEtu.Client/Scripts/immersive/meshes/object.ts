import * as THREE from 'three/webgpu';
import { isBigCoin } from '../util.ts';
import {
    addBigCoinGlow,
    addBlockDepth,
    addHazardGlow,
    addObjectAccent,
    addSpikeFace,
    createSpikeGeometry,
} from './accents.ts';
import type { MeshObjectData } from './types.ts';

type ObjectProfile = { accent: string; kind: string };
type ObjectBuilder = (object: MeshObjectData, color: THREE.Color, profile: ObjectProfile) => THREE.Mesh;

const OBJECT_BUILDERS = new Map<string, ObjectBuilder>([
    ['Block', buildBlock],
    ['Spike', buildSpike],
    ['Saw', buildSaw],
    ['Pad', buildPad],
    ['Ring', buildRing],
    ['Portal', buildPortal],
    ['Coin', buildCoin],
    ['Decoration', buildDecoration],
]);

export function buildMeshForObject(object: MeshObjectData, profile: ObjectProfile): THREE.Mesh | null {
    const build = OBJECT_BUILDERS.get(object.type);
    if (!build) {
        return null;
    }

    const color = new THREE.Color(object.color || '#38bdf8');
    const mesh = build(object, color, profile);
    mesh.position.set(object.x + object.width / 2, object.y + object.height / 2, 0);
    mesh.rotation.z += THREE.MathUtils.degToRad(object.rotation || 0);
    mesh.userData = { ...mesh.userData, type: object.type, id: object.id };
    return mesh;
}

function buildBlock(object: MeshObjectData, color: THREE.Color, profile: ObjectProfile) {
    const geometry = new THREE.BoxGeometry(object.width, object.height, 1.2);
    const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.24,
        metalness: 0.28,
        roughness: 0.38,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    addBlockDepth(mesh, object, color, profile);
    addObjectAccent(mesh, object, color, profile);
    return mesh;
}

function buildSpike(object: MeshObjectData, color: THREE.Color) {
    const geometry = createSpikeGeometry(object.width, object.height);
    const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.48,
        metalness: 0.18,
        roughness: 0.28,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    addSpikeFace(mesh, object, color);
    addHazardGlow(mesh, object, color);
    return mesh;
}

function buildSaw(object: MeshObjectData, color: THREE.Color) {
    const geometry = new THREE.CylinderGeometry(object.width * 0.45, object.width * 0.45, 0.45, 20, 1, false);
    const material = new THREE.MeshStandardMaterial({
        color,
        emissive: 0xffffff,
        emissiveIntensity: 0.15,
        metalness: 0.85,
        roughness: 0.22,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.rotation.x = Math.PI / 2;
    addHazardGlow(mesh, object, color);
    return mesh;
}

function buildPad(object: MeshObjectData, color: THREE.Color) {
    const geometry = new THREE.BoxGeometry(object.width, object.height, 1);
    const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.85,
        metalness: 0.35,
        roughness: 0.2,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.userData['pulse'] = 0.5;
    return mesh;
}

function buildRing(object: MeshObjectData, color: THREE.Color) {
    const geometry = new THREE.TorusGeometry(object.width * 0.45, 0.12, 12, 40);
    const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 1.25,
        metalness: 0.2,
        roughness: 0.18,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.userData['pulse'] = 0.8;
    return mesh;
}

function buildPortal(object: MeshObjectData, color: THREE.Color) {
    const geometry = new THREE.TorusGeometry(object.width * 0.4, 0.18, 16, 60);
    const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 1.55,
        transparent: true,
        opacity: 0.92,
        metalness: 0.2,
        roughness: 0.14,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.y = object.height / Math.max(object.width, 0.01);
    mesh.userData['pulse'] = 1;
    return mesh;
}

function buildCoin(object: MeshObjectData, color: THREE.Color) {
    const geometry = new THREE.CylinderGeometry(
        object.width * 0.5,
        object.width * 0.5,
        isBigCoin(object) ? 0.42 : 0.28,
        32
    );
    const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: isBigCoin(object) ? 1.85 : 1.2,
        metalness: 0.75,
        roughness: 0.22,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = Math.PI / 2;
    mesh.userData['pulse'] = isBigCoin(object) ? 1.15 : 0.65;
    if (isBigCoin(object)) {
        addBigCoinGlow(mesh, object, color);
    }
    return mesh;
}

type DecorationGeometry = (object: MeshObjectData) => THREE.BufferGeometry;

const DECORATION_GEOMETRIES = new Map<string, DecorationGeometry>([
    [
        'garden',
        (object) =>
            object.payload?.includes('flower')
                ? new THREE.IcosahedronGeometry(object.width * 0.45, 1)
                : new THREE.TetrahedronGeometry(object.width * 0.5, 0),
    ],
    ['circuit', (object) => new THREE.TorusKnotGeometry(object.width * 0.28, 0.055, 48, 8)],
    [
        'coast',
        (object) =>
            object.payload?.includes('comet')
                ? new THREE.ConeGeometry(object.width * 0.22, object.height, 12)
                : new THREE.OctahedronGeometry(object.width * 0.48, 1),
    ],
    [
        'sunrise',
        (object) =>
            object.payload?.includes('sun')
                ? new THREE.CircleGeometry(object.width * 0.45, 32)
                : new THREE.OctahedronGeometry(object.width * 0.42, 0),
    ],
    ['crystal', (object) => new THREE.ConeGeometry(object.width * 0.42, object.height * 1.1, 5)],
]);

const DEFAULT_DECORATION_GEOMETRY: DecorationGeometry = (object) => new THREE.OctahedronGeometry(object.width * 0.5, 1);

function buildDecoration(object: MeshObjectData, color: THREE.ColorRepresentation, profile: { kind: string }) {
    const geometry = (DECORATION_GEOMETRIES.get(profile.kind) ?? DEFAULT_DECORATION_GEOMETRY)(object);
    const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.58,
        wireframe: profile.kind === 'circuit' || (object.payload?.includes('warning') ?? false),
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData['pulse'] = 0.35;
    return mesh;
}
