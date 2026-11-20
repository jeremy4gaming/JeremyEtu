// Rendu des objets à ramasser (WebGPU, TSL) : éclats (cristaux ambrés vernis), éclats de rosée des défis (bleu-vert,
// irisés) et souvenirs (orbes irisés et leur halo). Un appel de dessin par sorte (instances) ; aucune
// allocation par image.
// Animations : ils tournent et flottent ; ramassés, ils montent en rétrécissant puis disparaissent. Ce qui sort d'une
// cachette jaillit d'elle en arc avant de se poser ; la rosée d'un défi éclôt de proche en proche le long du parcours,
// tremble quand le temps presse et s'évanouit si le défi est raté ; le souvenir d'un défi réussi sort de la fleur en
// tourbillonnant.

import * as THREE from 'three/webgpu';
import { color, float, mix, positionWorld, sin, time } from 'three/tsl';
import { POP_TIME, PRIZE_TIME } from './Interactive.ts';
import type { Room } from './Room.ts';
import { spriteCloud } from './Sprites.ts';
import type { State } from './Types.ts';

export interface PickupView {
    update(state: State, dt: number): void;
    dispose(): void;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (u: number) => u * u * (3 - 2 * u);
/** Rebond élastique en fin de course (0 → 1, dépasse un peu). */
const springy = (u: number) => (u >= 1 ? 1 : 1 - Math.cos(u * Math.PI * 2.5) * Math.exp(-u * 5) * (1 - u));
/** Durée de la montée d'un objet ramassé (s). */
const GONE_TIME = 0.25;

/** Cristal à six pans, pointe en haut et en bas, facettes nettes (normales par face). */
function crystalGeometry(radius: number, height: number): THREE.BufferGeometry {
    const pts = [
        new THREE.Vector2(0, -height / 2),
        new THREE.Vector2(radius, -height * 0.08),
        new THREE.Vector2(radius * 0.82, height * 0.12),
        new THREE.Vector2(0, height / 2),
    ];
    const g = new THREE.LatheGeometry(pts, 6).toNonIndexed();
    g.computeVertexNormals();
    return g;
}

/** Éclat : ambre vernis, qui scintille selon sa place (le reflet du ciel fait le reste). */
function shardMaterial(base: string, glow: string, strength: number): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({
        color: base,
        roughness: 0.16,
        metalness: 0.05,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
    });
    const twinkle = sin(time.mul(3.2).add(positionWorld.x.mul(1.7)).add(positionWorld.z.mul(1.3)))
        .mul(0.5)
        .add(0.5);
    m.emissiveNode = color(glow).mul(mix(float(strength * 0.55), float(strength), twinkle.pow(4)));
    return m;
}

interface Item {
    kind: 'shard' | 'dew' | 'memory';
    /** Index dans sa sorte (instance, ou souvenir n°). */
    slot: number;
    x: number;
    y: number;
    z: number;
    /** D'où il jaillit (cachette ou fleur), s'il n'est pas là dès le départ. */
    from: { x: number; y: number; z: number } | null;
    inside: number;
    trial: number;
    prize: number;
    /** Rang dans le parcours de son défi (rosée). */
    rank: number;
    phase: number;
    gone: number;
}

export function createPickups(scene: THREE.Scene, room: Room): PickupView {
    const list = room.pickups ?? [];
    const counts = { shard: 0, dew: 0, memory: 0 };
    const ranks = new Map<number, number>();
    const items: Item[] = list.map((p, i) => {
        const cache = p.inside !== undefined ? room.caches?.[p.inside] : undefined;
        const flower = p.prize !== undefined ? room.trials?.[p.prize] : undefined;
        const origin = cache ?? flower;
        const rank = p.trial !== undefined ? (ranks.get(p.trial) ?? 0) : 0;
        if (p.trial !== undefined) ranks.set(p.trial, rank + 1);
        return {
            kind: p.kind,
            slot: counts[p.kind]++,
            x: p.x,
            y: p.y,
            z: p.z,
            from: origin ? { x: origin.x, y: origin.y + (flower ? 0.9 : 0.5), z: origin.z } : null,
            inside: p.inside ?? -1,
            trial: p.trial ?? -1,
            prize: p.prize ?? -1,
            rank,
            phase: i * 0.7,
            gone: 0,
        };
    });

    const group = new THREE.Group();
    const shardGeometry = crystalGeometry(0.13, 0.42);
    const shardMat = shardMaterial('#ffc23d', '#ff9a1f', 0.9);
    const shards = new THREE.InstancedMesh(shardGeometry, shardMat, Math.max(1, counts.shard));
    shards.count = counts.shard;
    shards.castShadow = true;
    const dewGeometry = crystalGeometry(0.15, 0.4);
    const dewMat = shardMaterial('#7ef7ff', '#1fd2e8', 1.6);
    dewMat.iridescence = 0.6;
    const dews = new THREE.InstancedMesh(dewGeometry, dewMat, Math.max(1, counts.dew));
    dews.count = counts.dew;
    // Souvenir : orbe irisé, vernis, qui respire ; un halo doux autour (sprites).
    const memoryGeometry = new THREE.IcosahedronGeometry(0.3, 3);
    const memoryMat = new THREE.MeshPhysicalNodeMaterial({
        color: '#e8f8ff',
        roughness: 0.12,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
        iridescence: 1,
        iridescenceIOR: 1.4,
    });
    memoryMat.emissiveNode = color('#7fd0ff').mul(sin(time.mul(2.2)).mul(0.25).add(1.05));
    const memories = new THREE.InstancedMesh(memoryGeometry, memoryMat, Math.max(1, counts.memory));
    memories.count = counts.memory;
    memories.castShadow = true;
    const halo = spriteCloud(Math.max(1, counts.memory), {
        color: '#bfe8ff',
        size: 1.3,
        additive: true,
        perTint: true,
        opacity: 0.55,
    });
    for (const mesh of [shards, dews, memories]) {
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        group.add(mesh);
    }
    group.add(halo.object);
    scene.add(group);

    const dummy = new THREE.Object3D();
    let clock = 0;

    /** Sorti d'une cachette : invisible avant, puis en vol de la cachette à sa place. Renvoie l'échelle. */
    function popped(it: Item, s: State): number {
        const open = s.caches[it.inside]?.open ?? 0;
        if (open <= 0) return 0;
        const u = clamp01(open / POP_TIME);
        if (u >= 1 || !it.from) return 1;
        const k = smooth(u);
        dummy.position.set(
            it.from.x + (it.x - it.from.x) * k,
            it.from.y + (it.y - it.from.y) * k + Math.sin(u * Math.PI) * 1.3,
            it.from.z + (it.z - it.from.z) * k
        );
        return 0.4 + 0.6 * u;
    }

    /** Rosée d'un défi : éclosion de proche en proche, tremblement à la fin, évanouie après un échec. */
    function dew(it: Item, s: State, taken: boolean): number {
        const tr = s.trials[it.trial];
        if (!tr) return 0;
        if (tr.left > 0) {
            const scale = springy(clamp01((tr.since - it.rank * 0.07) / 0.35));
            return tr.left < 3 ? scale * (1 + Math.sin(clock * 22 + it.rank) * 0.12) : scale;
        }
        return tr.rest > 0 && !taken ? Math.max(0, 1 - tr.since / 0.35) : 0;
    }

    /** Prix d'un défi : il sort de la fleur en tourbillonnant une fois le défi réussi. */
    function prize(it: Item, s: State): number {
        const tr = s.trials[it.prize];
        if (!tr?.won) return 0;
        const u = clamp01(tr.since / PRIZE_TIME);
        if (u >= 1 || !it.from) return 1;
        const k = smooth(u);
        const swirl = (1 - u) * 0.8;
        dummy.position.set(
            it.from.x + (it.x - it.from.x) * k + Math.cos(u * 12) * swirl,
            it.from.y + (it.y - it.from.y) * k + Math.sin(u * Math.PI) * 1.5,
            it.from.z + (it.z - it.from.z) * k + Math.sin(u * 12) * swirl
        );
        return springy(u);
    }

    /** Écrit la place de l'objet `it` (dummy) ; renvoie son échelle (0 : invisible). */
    function place(it: Item, s: State, taken: boolean): number {
        dummy.position.set(it.x, it.y + Math.sin(clock * 2.4 + it.phase) * 0.08, it.z);
        let scale = 1;
        if (it.inside >= 0) scale = popped(it, s);
        else if (it.trial >= 0) scale = dew(it, s, taken);
        else if (it.prize >= 0) scale = prize(it, s);
        dummy.position.y += it.gone * 0.6;
        return scale * (1 - it.gone * 0.9);
    }

    return {
        update(s, dt) {
            clock += dt;
            for (let i = 0; i < items.length; i += 1) {
                const it = items[i]!;
                const taken = !!s.taken[i];
                it.gone = taken ? Math.min(1, it.gone + dt / GONE_TIME) : 0;
                let scale = it.gone >= 1 ? 0 : place(it, s, taken);
                if (it.kind === 'dew' && taken && it.gone >= 1) scale = 0;
                dummy.rotation.set(0, clock * 2 + it.phase + it.gone * 8, 0);
                dummy.scale.setScalar(Math.max(scale, 1e-4));
                if (scale <= 0) dummy.position.set(0, -500, 0);
                dummy.updateMatrix();
                const mesh = it.kind === 'shard' ? shards : it.kind === 'dew' ? dews : memories;
                mesh.setMatrixAt(it.slot, dummy.matrix);
                if (it.kind === 'memory') {
                    const p = halo.positions;
                    p[it.slot * 3] = dummy.position.x;
                    p[it.slot * 3 + 1] = dummy.position.y;
                    p[it.slot * 3 + 2] = dummy.position.z;
                    const t = halo.tints!;
                    t[it.slot * 4] = t[it.slot * 4 + 1] = t[it.slot * 4 + 2] = 1;
                    t[it.slot * 4 + 3] = scale * (0.8 + Math.sin(clock * 2.2) * 0.2);
                }
            }
            shards.instanceMatrix.needsUpdate = true;
            dews.instanceMatrix.needsUpdate = true;
            memories.instanceMatrix.needsUpdate = true;
            halo.touch();
        },
        dispose() {
            scene.remove(group);
            for (const g of [shardGeometry, dewGeometry, memoryGeometry]) g.dispose();
            for (const m of [shardMat, dewMat, memoryMat]) m.dispose();
            for (const mesh of [shards, dews, memories]) mesh.dispose();
            halo.dispose();
        },
    };
}
