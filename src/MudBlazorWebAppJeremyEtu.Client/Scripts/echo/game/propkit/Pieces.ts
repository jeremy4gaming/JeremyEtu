import * as THREE from 'three/webgpu';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { platformTop } from '../Levels.ts';
import { stylize, toonMaterial } from '../Look.ts';
import type { ToonSource } from '../Look.ts';
import { firstMesh, shadowMeshes, spawnOwned } from './Actor.ts';
import type {
    CheckpointEntry,
    Disposable,
    Gltf,
    MemoryEntry,
    PortalFrame,
    PropLevel,
    PropPickup,
    PropPortal,
    SpringEntry,
} from './Types.ts';

type Thorn = 'ThornsA' | 'ThornsB' | 'ThornsC';
const THORNS: Thorn[] = ['ThornsA', 'ThornsB', 'ThornsC'];
const THORN_WIDTH: Record<Thorn, number> = { ThornsA: 1.3, ThornsB: 1.5, ThornsC: 1.6 };
const present = <T>(value: T | null): value is T => value !== null;

// Gemmes : une seule InstancedMesh. Rotation et oscillation viennent de l'appelant, donc une centaine coûte un appel de dessin.
export function addGems(gltf: Gltf, shards: PropPickup[], group: THREE.Group): THREE.InstancedMesh | null {
    const shardNode = gltf.scene.getObjectByName('Shard');
    const gem = shardNode ? firstMesh(shardNode) : null;
    if (!gem || !shards.length) return null;
    const gems = new THREE.InstancedMesh(gem.geometry, toonMaterial(gem.material as ToonSource), shards.length);
    gems.frustumCulled = false;
    gems.castShadow = false;
    gems.userData['dynamic'] = true;
    group.add(gems);
    return gems;
}

export function addMemories(gltf: Gltf, level: PropLevel, group: THREE.Group, owned: Disposable[]): MemoryEntry[] {
    return level.pickups
        .filter((item) => item.kind === 'memory')
        .map((item) => {
            const actor = spawnOwned(gltf, 'MemoryOrb', owned);
            if (!actor) return null;
            actor.root.position.set(item.x, item.y, 3.1);
            actor.root.scale.setScalar(1.25);
            actor.root.userData['dynamic'] = true;
            actor.play('Orbit');
            group.add(actor.root);
            return { item, actor };
        })
        .filter(present);
}

export function addSprings(gltf: Gltf, level: PropLevel, group: THREE.Group, owned: Disposable[]): SpringEntry[] {
    return (level.springs ?? [])
        .map((spring) => {
            const actor = spawnOwned(gltf, 'Spring', owned);
            if (!actor) return null;
            actor.root.position.set(spring.x, spring.y, 3.3);
            actor.root.scale.setScalar(spring.w / 1.63);
            actor.root.userData['dynamic'] = true;
            actor.play('Idle');
            group.add(actor.root);
            const entry: SpringEntry = { spring, actor, lastAt: undefined };
            return entry;
        })
        .filter(present);
}

export function addCheckpoints(
    gltf: Gltf,
    level: PropLevel,
    group: THREE.Group,
    owned: Disposable[]
): CheckpointEntry[] {
    return level.checkpoints
        .map((checkpoint) => {
            const actor = spawnOwned(gltf, 'Checkpoint', owned);
            if (!actor) return null;
            actor.root.position.set(checkpoint.x, checkpoint.y, 0.5);
            actor.root.userData['dynamic'] = true;
            actor.play('Dim');
            group.add(actor.root);
            return { checkpoint, actor, lit: false };
        })
        .filter(present);
}

// La maquette d'épine dont la largeur d'origine est la plus proche de celle du danger.
function nearestThorn(width: number): Thorn {
    return THORNS.reduce((best, name) =>
        Math.abs(THORN_WIDTH[name] - width) < Math.abs(THORN_WIDTH[best] - width) ? name : best
    );
}

export function addThorns(gltf: Gltf, level: PropLevel, group: THREE.Group) {
    for (const hazard of level.hazards.filter((item) => !item.jet)) {
        const pick = nearestThorn(hazard.w);
        const node = gltf.scene.getObjectByName(pick);
        if (!node) continue;
        const thorn = clone(node);
        stylize(thorn, { thickness: 0.012 });
        thorn.position.set(hazard.x + hazard.w / 2, hazard.y, 2.65);
        thorn.scale.set(hazard.w / THORN_WIDTH[pick], 1, 1.1);
        shadowMeshes(thorn, false);
        group.add(thorn);
    }
}

// L'arche d'arrivée se pose sur le sol le plus haut sous son x, en fin de niveau.
export function addArch(gltf: Gltf, level: PropLevel, group: THREE.Group) {
    const arch = gltf.scene.getObjectByName('Arch');
    if (!arch) return;
    const x = level.length + 0.2;
    const floor = level.platforms
        .filter((item) => !item.oneWay && x >= item.x - 0.5 && x <= item.x + item.w + 0.5)
        .map((item) => platformTop(item, 0));
    const copy = clone(arch);
    stylize(copy, { thickness: 0.018 });
    copy.position.set(x, floor.length ? Math.max(...floor) : 0, 0.8);
    shadowMeshes(copy, true);
    group.add(copy);
}

function addPortalPlane(
    planeNode: THREE.Object3D,
    holder: THREE.Group,
    portal: PropPortal,
    owned: Disposable[],
    portalTexture?: (portal: PropPortal) => THREE.Texture | null
) {
    const plane = clone(planeNode);
    const mesh = firstMesh(plane);
    if (mesh) {
        const material = new THREE.MeshBasicMaterial({
            map: portalTexture?.(portal) ?? null,
            toneMapped: false,
        });
        mesh.material = material;
        owned.push({ dispose: () => material.dispose() });
    }
    holder.add(plane);
}

// Hub : un piédestal-lanterne de chaque côté de chaque portail.
function addPedestals(pedestal: THREE.Object3D, portal: PropPortal, group: THREE.Group) {
    for (const side of [-1, 1]) {
        const stand = clone(pedestal);
        stylize(stand, { thickness: 0.012 });
        stand.position.set(portal.x + side * 3.9, 0, 0.7);
        shadowMeshes(stand, true);
        group.add(stand);
    }
}

// Hub: a carved frame around each painting, and a pedestal lantern on each side.
export function addHubPortals(
    gltf: Gltf,
    level: PropLevel,
    group: THREE.Group,
    owned: Disposable[],
    portalTexture?: (portal: PropPortal) => THREE.Texture | null
): PortalFrame[] {
    const frames: PortalFrame[] = [];
    const frameNode = gltf.scene.getObjectByName('PortalFrame');
    const planeNode = gltf.scene.getObjectByName('PortalPlane');
    const pedestal = gltf.scene.getObjectByName('Pedestal');
    for (const portal of level.portals) {
        const holder = new THREE.Group();
        holder.position.set(portal.x, portal.y + portal.h / 2, 1.6);
        holder.scale.set(portal.w / 4.5, portal.h / 4.65, 1);
        group.add(holder);
        if (frameNode) {
            const frame = clone(frameNode);
            stylize(frame, { thickness: 0.02 });
            shadowMeshes(frame, true);
            holder.add(frame);
        }
        if (planeNode) addPortalPlane(planeNode, holder, portal, owned, portalTexture);
        frames.push({ portal, holder });
        if (pedestal) addPedestals(pedestal, portal, group);
    }
    return frames;
}
