import { isBigCoin } from './util.ts';
import * as THREE from 'three';
import { WORLD } from './config.ts';
import { trimLabel } from './util.ts';

export interface SceneryProfile {
    kind: string;
    accent: string;
    secondary: string;
    horizon: string;
}
export interface PresenceData {
    x?: number | string | null;
    y?: number | string | null;
    rotation?: number | string | null;
    connectionId?: string;
    playerName?: string;
    color?: string;
    isAlive?: boolean;
    mode?: string;
    progress?: number;
}
export interface RemotePlayer {
    group: THREE.Group;
    body: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
    label: THREE.Sprite;
    labelText: string;
    presence: PresenceData;
    target: THREE.Vector3;
    rotation: number;
}
export type DisposableMaterial = THREE.Material & { map?: THREE.Texture | null };
export type DisposableMesh = THREE.Object3D & {
    geometry?: THREE.BufferGeometry;
    material?: DisposableMaterial | DisposableMaterial[];
};
export interface MeshObjectData {
    id?: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    color?: string;
    payload?: string | null;
}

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

export function createSceneryElement(profile: SceneryProfile, x: number, index: number) {
    const group = new THREE.Group();
    const accent = new THREE.Color(index % 2 === 0 ? profile.accent : profile.secondary);
    const muted = new THREE.Color(profile.horizon);
    const baseY = 1.2 + (index % 3) * 0.35;
    group.position.set(x, 0, -5.6 - (index % 4) * 0.45);
    group.userData = { kind: 'SceneryElement', pulse: 0.25 + (index % 4) * 0.08, spin: index % 2 === 0 ? 0.12 : -0.08 };

    if (profile.kind === 'garden' || profile.kind === 'forest') {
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
        group.add(stem, bloom);
    } else if (profile.kind === 'circuit' || profile.kind === 'metro') {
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
        group.add(tower, node, wire);
    } else if (profile.kind === 'crystal' || profile.kind === 'frost') {
        const shard = new THREE.Mesh(
            new THREE.ConeGeometry(0.45 + (index % 3) * 0.08, 2.1 + (index % 4) * 0.35, 5),
            new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.58 })
        );
        shard.position.y = baseY + 0.65;
        shard.rotation.z = ((index % 3) - 1) * 0.18;
        group.add(shard);
    } else if (profile.kind === 'sunrise') {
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
        group.add(sun, cloud);
    } else if (profile.kind === 'coast') {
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
        group.add(wave, comet);
    } else if (profile.kind === 'orbit') {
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
        group.add(planet, orbit);
    } else if (profile.kind === 'storm') {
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
        group.add(bolt, cloud);
    } else if (profile.kind === 'volcanic') {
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
        group.add(vent, ember);
    } else {
        const diamond = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.58 + (index % 3) * 0.08),
            new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.64, wireframe: index % 2 === 0 })
        );
        diamond.position.y = 2.2 + (index % 4) * 0.45;
        group.add(diamond);
    }

    return group;
}

function addBigCoinGlow(mesh: THREE.Object3D, object: { width: number }, color: THREE.ColorRepresentation) {
    const ring = new THREE.Mesh(
        new THREE.TorusGeometry(object.width * 0.58, 0.045, 10, 40),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = Math.PI / 2;
    mesh.add(ring);
}

function addBlockDepth(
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

function createSpikeGeometry(width: number, height: number) {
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

function addSpikeFace(mesh: THREE.Object3D, object: { width: number; height: number }, color: THREE.Color) {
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

function addObjectAccent(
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

function addHazardGlow(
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

function buildDecorationMesh(object: MeshObjectData, color: THREE.ColorRepresentation, profile: { kind: string }) {
    let geometry;
    if (profile.kind === 'garden') {
        geometry = object.payload?.includes('flower')
            ? new THREE.IcosahedronGeometry(object.width * 0.45, 1)
            : new THREE.TetrahedronGeometry(object.width * 0.5, 0);
    } else if (profile.kind === 'circuit') {
        geometry = new THREE.TorusKnotGeometry(object.width * 0.28, 0.055, 48, 8);
    } else if (profile.kind === 'coast') {
        geometry = object.payload?.includes('comet')
            ? new THREE.ConeGeometry(object.width * 0.22, object.height, 12)
            : new THREE.OctahedronGeometry(object.width * 0.48, 1);
    } else if (profile.kind === 'sunrise') {
        geometry = object.payload?.includes('sun')
            ? new THREE.CircleGeometry(object.width * 0.45, 32)
            : new THREE.OctahedronGeometry(object.width * 0.42, 0);
    } else if (profile.kind === 'crystal') {
        geometry = new THREE.ConeGeometry(object.width * 0.42, object.height * 1.1, 5);
    } else {
        geometry = new THREE.OctahedronGeometry(object.width * 0.5, 1);
    }

    const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.58,
        wireframe: profile.kind === 'circuit' || (object.payload?.includes('warning') ?? false),
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.pulse = 0.35;
    return mesh;
}

export function disposeMesh(mesh: DisposableMesh) {
    if (mesh.children?.length) {
        for (const child of mesh.children) {
            disposeMesh(child);
        }
    }
    if (mesh.geometry) {
        mesh.geometry.dispose();
    }
    if (Array.isArray(mesh.material)) {
        for (const material of mesh.material) {
            material.map?.dispose();
            material.dispose();
        }
    } else if (mesh.material) {
        mesh.material.map?.dispose();
        mesh.material.dispose();
    }
}

export function createRemotePlayer(player: PresenceData): RemotePlayer {
    const color = new THREE.Color(player.color || '#22d3ee');
    const group = new THREE.Group();
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(WORLD.playerSize, WORLD.playerSize, WORLD.playerSize),
        new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.75,
            transparent: true,
            opacity: 0.42,
        })
    );
    const outline = new THREE.Mesh(
        new THREE.BoxGeometry(WORLD.playerSize * 1.08, WORLD.playerSize * 1.08, WORLD.playerSize * 1.08),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, wireframe: true })
    );
    const label = createPlayerLabel(player.playerName || 'Invite', color);

    group.add(outline, body, label);
    group.position.set(Number(player.x) || 0, Number(player.y) || 0, -0.2);
    return {
        group,
        body,
        label,
        labelText: trimLabel(player.playerName || 'Invite'),
        presence: player,
        target: group.position.clone(),
        rotation: Number(player.rotation) || 0,
    };
}

export function updateRemoteAppearance(remote: RemotePlayer, colorValue: THREE.ColorRepresentation | undefined) {
    const color = new THREE.Color(colorValue || '#22d3ee');
    remote.body?.material?.color?.copy(color);
    remote.body?.material?.emissive?.copy(color);
    remote.group.remove(remote.label);
    disposeMesh(remote.label);
    remote.label = createPlayerLabel(remote.labelText, color);
    remote.group.add(remote.label);
}

function createPlayerLabel(name: unknown, color: THREE.Color) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 72;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas context unavailable');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'rgba(15, 23, 42, 0.72)';
    context.strokeStyle = `#${color.getHexString()}`;
    context.lineWidth = 4;
    context.roundRect(8, 10, 240, 48, 14);
    context.fill();
    context.stroke();
    context.fillStyle = '#f8fafc';
    context.font = '600 24px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(trimLabel(name), 128, 35, 214);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
    sprite.position.set(0, 1.35, 0);
    sprite.scale.set(2.4, 0.68, 1);
    return sprite;
}

export function updateRemoteLabel(remote: RemotePlayer, name: unknown) {
    const labelText = trimLabel(name);
    if (remote.labelText === labelText) {
        return;
    }

    remote.group.remove(remote.label);
    disposeMesh(remote.label);
    remote.label = createPlayerLabel(labelText, new THREE.Color(remote.presence.color || '#22d3ee'));
    remote.labelText = labelText;
    remote.group.add(remote.label);
}

export function buildMeshForObject(
    object: MeshObjectData,
    profile: { accent: string; kind: string }
): THREE.Mesh | null {
    const color = new THREE.Color(object.color || '#38bdf8');
    let geometry;
    let material;
    let mesh;

    switch (object.type) {
        case 'Block':
            geometry = new THREE.BoxGeometry(object.width, object.height, 1.2);
            material = new THREE.MeshStandardMaterial({
                color,
                emissive: color,
                emissiveIntensity: 0.24,
                metalness: 0.28,
                roughness: 0.38,
            });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            addBlockDepth(mesh, object, color, profile);
            addObjectAccent(mesh, object, color, profile);
            break;
        case 'Spike':
            geometry = createSpikeGeometry(object.width, object.height);
            material = new THREE.MeshStandardMaterial({
                color,
                emissive: color,
                emissiveIntensity: 0.48,
                metalness: 0.18,
                roughness: 0.28,
            });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            addSpikeFace(mesh, object, color);
            addHazardGlow(mesh, object, color);
            break;
        case 'Saw':
            geometry = new THREE.CylinderGeometry(object.width * 0.45, object.width * 0.45, 0.45, 20, 1, false);
            material = new THREE.MeshStandardMaterial({
                color,
                emissive: 0xffffff,
                emissiveIntensity: 0.15,
                metalness: 0.85,
                roughness: 0.22,
            });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.rotation.x = Math.PI / 2;
            addHazardGlow(mesh, object, color);
            break;
        case 'Pad':
            geometry = new THREE.BoxGeometry(object.width, object.height, 1);
            material = new THREE.MeshStandardMaterial({
                color,
                emissive: color,
                emissiveIntensity: 0.85,
                metalness: 0.35,
                roughness: 0.2,
            });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.userData.pulse = 0.5;
            break;
        case 'Ring':
            geometry = new THREE.TorusGeometry(object.width * 0.45, 0.12, 12, 40);
            material = new THREE.MeshStandardMaterial({
                color,
                emissive: color,
                emissiveIntensity: 1.25,
                metalness: 0.2,
                roughness: 0.18,
            });
            mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.userData.pulse = 0.8;
            break;
        case 'Portal':
            geometry = new THREE.TorusGeometry(object.width * 0.4, 0.18, 16, 60);
            material = new THREE.MeshStandardMaterial({
                color,
                emissive: color,
                emissiveIntensity: 1.55,
                transparent: true,
                opacity: 0.92,
                metalness: 0.2,
                roughness: 0.14,
            });
            mesh = new THREE.Mesh(geometry, material);
            mesh.scale.y = object.height / Math.max(object.width, 0.01);
            mesh.userData.pulse = 1;
            break;
        case 'Coin':
            geometry = new THREE.CylinderGeometry(
                object.width * 0.5,
                object.width * 0.5,
                isBigCoin(object) ? 0.42 : 0.28,
                32
            );
            material = new THREE.MeshStandardMaterial({
                color,
                emissive: color,
                emissiveIntensity: isBigCoin(object) ? 1.85 : 1.2,
                metalness: 0.75,
                roughness: 0.22,
            });
            mesh = new THREE.Mesh(geometry, material);
            mesh.rotation.x = Math.PI / 2;
            mesh.userData.pulse = isBigCoin(object) ? 1.15 : 0.65;
            if (isBigCoin(object)) {
                addBigCoinGlow(mesh, object, color);
            }
            break;
        case 'Decoration':
            mesh = buildDecorationMesh(object, color, profile);
            break;
        default:
            return null;
    }

    mesh.position.set(object.x + object.width / 2, object.y + object.height / 2, 0);
    mesh.rotation.z += THREE.MathUtils.degToRad(object.rotation || 0);
    mesh.userData = { ...mesh.userData, type: object.type, id: object.id };
    return mesh;
}
