// Rendu des objets à ramasser (WebGPU, TSL ; charte : docs/echo/matieres.md) : éclats (cristaux d'ambre à six pans
// biseautés), rosée des défis (gouttes d'eau lisses) et souvenirs (orbes de verre irisé, une lumière qui tourbillonne
// au cœur, et leur halo). Vraie transmission en ultra (réfraction, absorption, légère dispersion), verre simulé
// ailleurs ; une lueur propre les rend lisibles de loin. Un appel de dessin par sorte (instances) ; aucune
// allocation par image.
// Animations : ils tournent et flottent ; ramassés, ils montent en rétrécissant puis disparaissent. Ce qui sort d'une
// cachette jaillit d'elle en arc avant de se poser ; la rosée d'un défi éclôt de proche en proche le long du parcours,
// tremble quand le temps presse et s'évanouit si le défi est raté ; le souvenir d'un défi réussi sort de la fleur en
// tourbillonnant.

import * as THREE from 'three/webgpu';
import {
    float,
    mix,
    normalView,
    positionLocal,
    positionViewDirection,
    positionWorld,
    pow,
    saturate,
    sin,
    time,
    vec3,
} from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { fakeGlass, glass, noise01, rgb, rim } from './Materials.ts';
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

/** Cristal à six pans biseautés, pointe en haut et en bas : facettes nettes (normales par face), comme un vrai cristal. */
function crystalGeometry(radius: number, height: number): THREE.BufferGeometry {
    const pts = [
        new THREE.Vector2(0, -height / 2),
        new THREE.Vector2(radius * 0.9, -height * 0.11),
        new THREE.Vector2(radius, -height * 0.06),
        new THREE.Vector2(radius, height * 0.04),
        new THREE.Vector2(radius * 0.9, height * 0.12),
        new THREE.Vector2(0.004, height / 2),
    ];
    const g = new THREE.LatheGeometry(pts, 6).toNonIndexed();
    g.computeVertexNormals();
    return g;
}

/** Goutte de rosée : lisse, ronde en bas, pointue en haut. */
function dropGeometry(radius: number, height: number): THREE.BufferGeometry {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i += 1) {
        const t = Math.PI * (1 - i / 24);
        pts.push(new THREE.Vector2(radius * Math.sin(t) * Math.sin(t / 2), (height / 2) * Math.cos(t)));
    }
    const g = new THREE.LatheGeometry(pts, 40);
    g.deleteAttribute('uv');
    const out = mergeVertices(g, 1e-5);
    g.dispose();
    out.computeVertexNormals();
    return out;
}

/**
 * Cristal ou goutte (charte : famille « cristal » / « eau ») : vraie transmission en ultra (réfraction, absorption
 * teintée, légère dispersion), verre simulé ailleurs (cœur plus clair que les bords). Toujours une lueur propre, qui
 * scintille selon sa place : un objet à ramasser se voit de loin.
 */
function gemMaterial(o: {
    base: string;
    glow: string;
    strength: number;
    ior: number;
    dispersion: number;
    absorb: number;
}): { material: THREE.MeshPhysicalNodeMaterial; release: () => void } {
    const m = new THREE.MeshPhysicalNodeMaterial({
        color: o.base,
        roughness: 0.05,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        ior: o.ior,
        thickness: 0.25,
        attenuationColor: o.base,
        attenuationDistance: o.absorb,
        dispersion: o.dispersion,
        specularIntensity: 1,
    });
    const twinkle = sin(time.mul(3.2).add(positionWorld.x.mul(1.7)).add(positionWorld.z.mul(1.3)))
        .mul(0.5)
        .add(0.5)
        .clamp(0, 1); // jamais négatif : une puissance d'un négatif donne NaN (taches blanches au halo)
    const core = pow(saturate(normalView.dot(positionViewDirection)), float(2)).mul(fakeGlass.mul(0.4).add(0.6));
    // Lueur propre (lisibilité de loin) modulée par l'orientation des facettes : le cristal garde son modelé.
    const glow = mix(float(o.strength * 0.3), float(o.strength), twinkle.mul(twinkle).mul(twinkle).mul(twinkle)).add(
        core
    );
    m.emissiveNode = rgb(o.glow)
        .mul(glow)
        .add(rim(rgb(o.base), 0.35, 4));
    return { material: m, release: glass(m, 0.6) };
}

/** Souvenir : orbe de verre irisé, une lumière qui tourbillonne au cœur (vue à travers le verre). */
function memoryMaterial(): { material: THREE.MeshPhysicalNodeMaterial; release: () => void } {
    const m = new THREE.MeshPhysicalNodeMaterial({
        color: '#eaf8ff',
        roughness: 0.04,
        ior: 1.45,
        thickness: 0.5,
        attenuationColor: '#bfe8ff',
        attenuationDistance: 1,
        iridescence: 0.8,
        iridescenceIOR: 1.4,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
    });
    const facing = saturate(normalView.dot(positionViewDirection));
    const swirl = noise01(positionLocal.mul(5).add(vec3(0, time.mul(0.4), 0)));
    const breathe = sin(time.mul(2.2)).mul(0.25).add(1);
    const core = pow(facing, float(2.2))
        .mul(swirl.mul(1.2).add(0.5))
        .mul(breathe)
        .mul(2.6)
        .add(pow(facing, float(8)).mul(breathe).mul(4));
    m.emissiveNode = rgb('#7fd0ff')
        .mul(core.add(0.25))
        .add(rim(rgb('#d8f2ff'), 0.6, 3));
    return { material: m, release: glass(m, 0.7) };
}

interface Item {
    /** Gouttes de Source et objets de quête : dessinés par RealmView.ts. */
    kind: 'shard' | 'dew' | 'memory' | 'drop' | 'item';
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
    const counts = { shard: 0, dew: 0, memory: 0, drop: 0, item: 0 };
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
    const shardGem = gemMaterial({
        base: '#e08a1c',
        glow: '#ff9a1f',
        strength: 0.9,
        ior: 1.55,
        dispersion: 0.25,
        absorb: 0.3,
    });
    const shardMat = shardGem.material;
    const shards = new THREE.InstancedMesh(shardGeometry, shardMat, Math.max(1, counts.shard));
    shards.count = counts.shard;
    shards.castShadow = true;
    const dewGeometry = dropGeometry(0.17, 0.42);
    const dewGem = gemMaterial({
        base: '#9ff8ff',
        glow: '#1fd2e8',
        strength: 1.5,
        ior: 1.33,
        dispersion: 0,
        absorb: 0.6,
    });
    const dewMat = dewGem.material;
    const dews = new THREE.InstancedMesh(dewGeometry, dewMat, Math.max(1, counts.dew));
    dews.count = counts.dew;
    // Souvenir : orbe irisé, vernis, qui respire ; un halo doux autour (sprites).
    const memoryGeometry = new THREE.SphereGeometry(0.3, 48, 32);
    const memoryLook = memoryMaterial();
    const memoryMat = memoryLook.material;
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
                if (it.kind === 'drop' || it.kind === 'item') continue;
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
            for (const look of [shardGem, dewGem, memoryLook]) look.release();
            for (const mesh of [shards, dews, memories]) mesh.dispose();
            halo.dispose();
        },
    };
}
