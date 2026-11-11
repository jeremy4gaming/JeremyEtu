import * as THREE from 'three/webgpu';
import { createLineMesh } from './line.ts';
import type { SceneryProfile } from './types.ts';

interface SceneryFrame {
    profile: SceneryProfile;
    index: number;
    baseY: number;
    accent: THREE.Color;
    muted: THREE.Color;
}

type SceneryBuilder = (frame: SceneryFrame) => THREE.Object3D[];

export function createSceneryElement(profile: SceneryProfile, x: number, index: number) {
    const group = new THREE.Group();
    const accent = new THREE.Color(index % 2 === 0 ? profile.accent : profile.secondary);
    const muted = new THREE.Color(profile.horizon);
    const baseY = 1.2 + (index % 3) * 0.35;
    group.position.set(x, 0, -5.6 - (index % 4) * 0.45);
    group.userData = { kind: 'SceneryElement', pulse: 0.25 + (index % 4) * 0.08, spin: index % 2 === 0 ? 0.12 : -0.08 };

    const build = SCENERY_BUILDERS.get(profile.kind) ?? buildDiamond;
    group.add(...build({ profile, index, baseY, accent, muted }));
    return group;
}

const SCENERY_BUILDERS = new Map<string, SceneryBuilder>([
    ['garden', buildBloom],
    ['forest', buildBloom],
    ['circuit', buildCircuit],
    ['metro', buildCircuit],
    ['crystal', buildShard],
    ['frost', buildShard],
    ['sunrise', buildSunrise],
    ['coast', buildCoast],
    ['orbit', buildOrbit],
    ['storm', buildStorm],
    ['volcanic', buildVolcanic],
]);

function buildBloom({ profile, index, baseY, accent, muted }: SceneryFrame) {
    const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.08, 2 + (index % 3) * 0.45, 8),
        new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.65 })
    );
    stem.position.y = baseY;
    const bloomGeometry =
        profile.kind === 'forest'
            ? new THREE.ConeGeometry(0.7 + (index % 3) * 0.08, 1.4, 5)
            : new THREE.IcosahedronGeometry(0.45 + (index % 3) * 0.1, 0);
    const bloom = new THREE.Mesh(
        bloomGeometry,
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.72 })
    );
    bloom.position.y = baseY + 1.15;
    return [stem, bloom];
}

function buildCircuit({ index, baseY, accent, muted }: SceneryFrame) {
    const tower = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 2.2 + (index % 3) * 0.55, 0.18),
        new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.55 })
    );
    tower.position.y = baseY;
    const node = new THREE.Mesh(
        new THREE.TorusGeometry(0.45, 0.035, 8, 24),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.9 })
    );
    node.position.y = baseY + 1.2;
    const wire = createLineMesh(-0.8, 0.8, baseY + 1.65, accent, 0.5, 0);
    return [tower, node, wire];
}

function buildShard({ index, baseY, accent }: SceneryFrame) {
    const shard = new THREE.Mesh(
        new THREE.ConeGeometry(0.45 + (index % 3) * 0.08, 2.1 + (index % 4) * 0.35, 5),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.58 })
    );
    shard.position.y = baseY + 0.65;
    shard.rotation.z = ((index % 3) - 1) * 0.18;
    return [shard];
}

function buildSunrise({ index, accent, muted }: SceneryFrame) {
    const sun = new THREE.Mesh(
        new THREE.CircleGeometry(0.55 + (index % 4) * 0.08, 32),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.58, depthWrite: false })
    );
    sun.position.y = 3.2 + Math.sin(index) * 0.55;
    const cloud = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 0.22, 0.1),
        new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.38 })
    );
    cloud.position.y = 2.5 + (index % 2) * 0.65;
    return [sun, cloud];
}

function buildCoast({ profile, index, accent }: SceneryFrame) {
    const wave = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.035, 8, 36, Math.PI),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.65 })
    );
    wave.position.y = 1.3 + (index % 3) * 0.28;
    wave.rotation.z = Math.PI;
    const comet = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 1.2, 10),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.secondary), transparent: true, opacity: 0.52 })
    );
    comet.position.set(0.35, 3.8 + (index % 4) * 0.35, 0);
    comet.rotation.z = -1.05;
    return [wave, comet];
}

function buildOrbit({ profile, index, accent }: SceneryFrame) {
    const planet = new THREE.Mesh(
        new THREE.CircleGeometry(0.5 + (index % 3) * 0.12, 32),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.62, depthWrite: false })
    );
    planet.position.y = 2.2 + (index % 5) * 0.45;
    const orbit = new THREE.Mesh(
        new THREE.TorusGeometry(0.85, 0.018, 8, 40),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(profile.secondary), transparent: true, opacity: 0.38 })
    );
    orbit.position.y = planet.position.y;
    orbit.rotation.z = 0.35;
    return [planet, orbit];
}

function buildStorm({ index, accent, muted }: SceneryFrame) {
    const bolt = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 1.9 + (index % 3) * 0.25, 0.08),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.68 })
    );
    bolt.position.y = 2.6 + (index % 4) * 0.28;
    bolt.rotation.z = index % 2 === 0 ? 0.45 : -0.45;
    const cloud = new THREE.Mesh(
        new THREE.BoxGeometry(1.7, 0.28, 0.08),
        new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.46 })
    );
    cloud.position.y = bolt.position.y + 0.8;
    return [bolt, cloud];
}

function buildVolcanic({ index, baseY, accent, muted }: SceneryFrame) {
    const vent = new THREE.Mesh(
        new THREE.ConeGeometry(0.55 + (index % 3) * 0.12, 1.8 + (index % 3) * 0.28, 5),
        new THREE.MeshBasicMaterial({ color: muted, transparent: true, opacity: 0.66 })
    );
    vent.position.y = baseY + 0.4;
    const ember = new THREE.Mesh(
        new THREE.CircleGeometry(0.18 + (index % 2) * 0.06, 16),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.8, depthWrite: false })
    );
    ember.position.y = vent.position.y + 1.15;
    return [vent, ember];
}

function buildDiamond({ index, accent }: SceneryFrame) {
    const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.58 + (index % 3) * 0.08),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.64, wireframe: index % 2 === 0 })
    );
    diamond.position.y = 2.2 + (index % 4) * 0.45;
    return [diamond];
}
