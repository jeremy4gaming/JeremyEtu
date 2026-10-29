// Level props from the Blender-built props.glb: gems and seed-orbs, spring, checkpoint,
// goal arch, thorns, portal frames and pedestals. Skeletal props get their own mixer;
// the many shards share one InstancedMesh. Everything is positioned from level data.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { platformTop } from './Levels.js';
import { stylize, toonMaterial } from './Look.js';

const THORNS = ['ThornsA', 'ThornsB', 'ThornsC'];
const THORN_WIDTH = { ThornsA: 1.3, ThornsB: 1.5, ThornsC: 1.6 };

function spawn(gltf, name) {
    const source = gltf.scene.getObjectByName(name);
    if (!source) return null;
    const root = clone(source); stylize(root, { thickness: 0.012 });
    root.traverse(object => { if (object.isMesh || object.isSkinnedMesh) { object.castShadow = true; object.receiveShadow = true; object.frustumCulled = false; } });
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map();
    for (const clip of gltf.animations) {
        // Only clips whose tracks bind inside this node are kept, so a shared file never warns.
        const bound = clip.tracks.some(track => { const target = track.name.split('.')[0]; return root.getObjectByName(target) || target === root.name; });
        if (bound) actions.set(clip.name, mixer.clipAction(clip));
    }
    let current = null;
    return {
        root, actions,
        play(clipName, { once = false, restart = false, fade = 0.1 } = {}) {
            const next = actions.get(clipName);
            if (!next) return;
            if (next === current && !restart) return;
            next.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
            next.clampWhenFinished = once; next.enabled = true;
            if (current && current !== next) current.crossFadeTo(next, fade, false);
            next.play(); current = next;
        },
        update(dt) { mixer.update(dt); },
        dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root); }
    };
}

function firstMesh(root) { let found = null; root.traverse(object => { if (!found && object.isMesh) found = object; }); return found; }

export function createPropKit(gltf, level, parent, { portalTexture } = {}) {
    const group = new THREE.Group(); group.name = 'PropKit'; parent.add(group);
    const owned = [];
    const own = actor => { if (actor) { owned.push(actor); } return actor; };

    // Shards: one instanced gem. Spin and bob are driven here, so a hundred cost one draw call.
    const gem = gltf.scene.getObjectByName('Shard') ? firstMesh(gltf.scene.getObjectByName('Shard')) : null;
    const shards = level.pickups.filter(item => item.kind !== 'memory');
    let gems = null;
    if (gem && shards.length) {
        gems = new THREE.InstancedMesh(gem.geometry, toonMaterial(gem.material), shards.length);
        gems.frustumCulled = false; gems.castShadow = false; gems.userData.dynamic = true; group.add(gems);
    }
    const memories = level.pickups.filter(item => item.kind === 'memory').map(item => {
        const actor = own(spawn(gltf, 'MemoryOrb')); if (!actor) return null;
        actor.root.position.set(item.x, item.y, 3.1); actor.root.scale.setScalar(1.25); actor.root.userData.dynamic = true; actor.play('Orbit'); group.add(actor.root);
        return { item, actor };
    }).filter(Boolean);

    const springs = (level.springs ?? []).map(spring => {
        const actor = own(spawn(gltf, 'Spring')); if (!actor) return null;
        actor.root.position.set(spring.x, spring.y, 3.3); actor.root.scale.setScalar(spring.w / 1.63); actor.root.userData.dynamic = true; actor.play('Idle'); group.add(actor.root);
        return { spring, actor, lastAt: undefined };
    }).filter(Boolean);

    const checkpoints = level.checkpoints.map(checkpoint => {
        const actor = own(spawn(gltf, 'Checkpoint')); if (!actor) return null;
        actor.root.position.set(checkpoint.x, checkpoint.y, 0.5); actor.root.userData.dynamic = true; actor.play('Dim'); group.add(actor.root);
        return { checkpoint, actor, lit: false };
    }).filter(Boolean);

    for (const hazard of level.hazards.filter(item => !item.jet)) {
        const pick = THORNS.reduce((best, name) => Math.abs(THORN_WIDTH[name] - hazard.w) < Math.abs(THORN_WIDTH[best] - hazard.w) ? name : best, THORNS[0]);
        const node = gltf.scene.getObjectByName(pick); if (!node) continue;
        const thorn = clone(node); stylize(thorn, { thickness: 0.012 }); thorn.position.set(hazard.x + hazard.w / 2, hazard.y, 2.65); thorn.scale.set(hazard.w / THORN_WIDTH[pick], 1, 1.1);
        thorn.traverse(object => { if (object.isMesh) { object.castShadow = false; object.receiveShadow = true; } }); group.add(thorn);
    }

    if (level.kind !== 'hub' && level.kind !== 'infini') {
        const arch = gltf.scene.getObjectByName('Arch');
        if (arch) {
            const x = level.length + 0.2;
            const floor = level.platforms.filter(item => !item.oneWay && x >= item.x - 0.5 && x <= item.x + item.w + 0.5).map(item => platformTop(item, 0));
            const clone3 = clone(arch); stylize(clone3, { thickness: 0.018 }); clone3.position.set(x, floor.length ? Math.max(...floor) : 0, 0.8);
            clone3.traverse(object => { if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; } }); group.add(clone3);
        }
    }

    // Hub: a carved frame around each painting, and a pedestal lantern on each side.
    const frames = [];
    if (level.kind === 'hub') {
        const frameNode = gltf.scene.getObjectByName('PortalFrame'); const planeNode = gltf.scene.getObjectByName('PortalPlane'); const pedestal = gltf.scene.getObjectByName('Pedestal');
        for (const portal of level.portals) {
            const holder = new THREE.Group(); holder.position.set(portal.x, portal.y + portal.h / 2, 1.6); holder.scale.set(portal.w / 4.5, portal.h / 4.65, 1); group.add(holder);
            if (frameNode) { const frame = clone(frameNode); stylize(frame, { thickness: 0.02 }); frame.traverse(object => { if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; } }); holder.add(frame); }
            if (planeNode) {
                const plane = clone(planeNode); const mesh = firstMesh(plane);
                if (mesh) { mesh.material = new THREE.MeshBasicMaterial({ map: portalTexture?.(portal) ?? null, toneMapped: false }); owned.push({ dispose: () => mesh.material.dispose() }); }
                holder.add(plane);
            }
            frames.push({ portal, holder });
            if (pedestal) for (const side of [-1, 1]) { const stand = clone(pedestal); stylize(stand, { thickness: 0.012 }); stand.position.set(portal.x + side * 3.9, 0, 0.7); stand.traverse(object => { if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; } }); group.add(stand); }
        }
    }

    const matrix = new THREE.Matrix4(); const quaternion = new THREE.Quaternion(); const scale = new THREE.Vector3(); const position = new THREE.Vector3(); const axis = new THREE.Vector3(0, 1, 0);
    const pops = new Map();
    return {
        group, frames, usesGems: !!gems, usesMemories: memories.length > 0,
        update(state, dt, reduced = false) {
            const step = Math.min(dt, 0.05);
            if (gems) {
                shards.forEach((item, index) => {
                    let size = 1.45;
                    if (item.collected) { const age = pops.get(item) ?? 0; pops.set(item, age + step); size = age < 0.18 ? 1.45 * (1 + age / 0.18 * 0.5) * (1 - age / 0.18) : 0; }
                    const spin = reduced ? 0.4 : state.time * 2.2 + item.x; const bob = reduced ? 0 : Math.sin(state.time * 2.4 + item.x * 1.7) * 0.06;
                    position.set(item.x, item.y + bob, 3.1); quaternion.setFromAxisAngle(axis, spin); scale.setScalar(size); matrix.compose(position, quaternion, scale); gems.setMatrixAt(index, matrix);
                });
                gems.instanceMatrix.needsUpdate = true;
            }
            for (const entry of memories) { entry.actor.root.visible = !entry.item.collected; if (!reduced || !entry.actor.root.visible) entry.actor.update(entry.item.collected ? 0 : step); }
            for (const entry of springs) {
                if (entry.spring.at !== undefined && entry.spring.at !== entry.lastAt) { entry.lastAt = entry.spring.at; entry.actor.play('Squash', { once: true, restart: true, fade: 0.02 }); }
                else if (!entry.actor.actions.get('Squash')?.isRunning()) entry.actor.play('Idle');
                entry.actor.update(reduced ? 0 : step);
            }
            for (const entry of checkpoints) {
                const lit = entry.checkpoint.x <= state.checkpoint.x;
                if (lit !== entry.lit) { entry.lit = lit; entry.actor.play(lit ? 'Lit' : 'Dim', { fade: 0.25 }); }
                entry.actor.update(reduced ? 0 : step);
            }
        },
        dispose() { for (const actor of owned) actor.dispose?.(); gems?.dispose(); parent.remove(group); }
    };
}
