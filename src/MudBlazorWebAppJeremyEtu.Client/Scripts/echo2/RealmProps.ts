// Rendu des mécaniques du monde ouvert (2/2) : plateformes rythmées (plateau tournant, dalle qui bascule, plateforme
// qui clignote), interrupteurs et portes d'énigme, bornes et arrivées des courses. Pierre sculptée aux runes qui
// s'allument (RealmLook.ts) : la lumière dit l'état (enfoncé, résolu, bientôt parti). Sans allocation par image.

import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { groupDown } from './Puzzle.ts';
import { lightMaterial, runeStoneMaterial } from './RealmLook.ts';
import type { Part } from './RealmParts.ts';
import { rhythmLook, type RhythmLook } from './Rhythm.ts';
import type { Room } from './Room.ts';

const dummy = new THREE.Object3D();
const look: RhythmLook = { present: true, warn: 0, angle: 0, flip: 0, grow: 1 };

/** Un maillage seul, avec l'attribut `glow` (une seule « instance »). */
function glowing(geometry: THREE.BufferGeometry, material: THREE.Material) {
    const glow = new Float32Array(1);
    geometry.setAttribute('glow', new THREE.InstancedBufferAttribute(glow, 1));
    const mesh = new THREE.InstancedMesh(geometry, material, 1);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return { mesh, glow };
}

function setGlow(mesh: THREE.InstancedMesh, glow: Float32Array, value: number): void {
    if (glow[0] === value) return;
    glow[0] = value;
    mesh.geometry.getAttribute('glow')!.needsUpdate = true;
}

function place(mesh: THREE.InstancedMesh): void {
    dummy.updateMatrix();
    mesh.setMatrixAt(0, dummy.matrix);
    mesh.instanceMatrix.needsUpdate = true;
}

/** Plateformes rythmées : disque de pierre qui tourne, dalle qui tremble puis bascule, dalle de lumière qui clignote. */
export function createRhythms(scene: THREE.Scene, room: Room): Part {
    const list = room.rhythms ?? [];
    const stone = runeStoneMaterial('#8d8676', '#7ef0ff');
    const crystal = runeStoneMaterial('#9fb7c9', '#b48cff', 1.6);
    const items = list.map((r) => {
        const b = room.solids[r.solid]!;
        const geometry =
            r.kind === 'turn'
                ? new THREE.CylinderGeometry(Math.min(b.w, b.d) * 0.54, Math.min(b.w, b.d) * 0.5, b.h, 48)
                : new THREE.BoxGeometry(b.w, b.h, b.d, 1, 1, 1);
        const g = glowing(geometry, r.kind === 'blink' ? crystal : stone);
        scene.add(g.mesh);
        return { r, b, ...g };
    });
    return {
        update(s, _dt, clock) {
            for (const it of items) {
                const { r, b } = it;
                rhythmLook(r, s.time, look);
                const shake = look.warn > 0 ? Math.sin(clock * 60) * 0.04 * look.warn : 0;
                dummy.position.set(r.home.x + b.w / 2 + shake, r.home.y + b.h / 2, r.home.z + b.d / 2);
                dummy.rotation.set(r.kind === 'flip' ? look.flip * Math.PI : 0, r.kind === 'turn' ? look.angle : 0, 0);
                const s3 =
                    r.kind === 'blink' ? Math.max(1e-4, look.grow) : r.kind === 'flip' || look.present ? 1 : 1e-4;
                dummy.scale.set(s3, s3, s3);
                place(it.mesh);
                setGlow(
                    it.mesh,
                    it.glow,
                    r.kind === 'turn' ? 0.6 : look.warn > 0 ? (Math.sin(clock * 24) > 0 ? 1 : 0.2) : 0.35
                );
            }
        },
        dispose() {
            for (const it of items) {
                scene.remove(it.mesh);
                it.mesh.geometry.dispose();
            }
            stone.dispose();
            crystal.dispose();
        },
    };
}

/** Interrupteurs (plaques, boutons) et portes : enfoncés, ils s'allument ; résolue, la porte monte et luit. */
export function createPuzzles(scene: THREE.Scene, room: Room): Part {
    const switches = room.switches ?? [];
    const doors = room.doors ?? [];
    const plateMat = runeStoneMaterial('#7d776a', '#8dffb4');
    const doorMat = runeStoneMaterial('#6f6a60', '#8dffb4', 0.8);
    const sw = switches.map((w) => {
        const geometry =
            w.kind === 'plate'
                ? new THREE.CylinderGeometry(0.9, 1, 0.18, 40)
                : new THREE.CylinderGeometry(0.32, 0.4, 0.9, 24);
        const g = glowing(geometry, plateMat);
        scene.add(g.mesh);
        return { w, ...g };
    });
    const dr = doors.map((d) => {
        const b = room.solids[d.solid]!;
        const g = glowing(new THREE.BoxGeometry(b.w, b.h, b.d), doorMat);
        scene.add(g.mesh);
        return { d, b, ...g };
    });
    return {
        update(s, _dt, clock) {
            for (let k = 0; k < sw.length; k += 1) {
                const it = sw[k]!;
                const down = s.realm.switches[k]! > 0;
                const press = down ? 1 : 0;
                const plate = it.w.kind === 'plate';
                dummy.position.set(it.w.x, it.w.y + (plate ? 0.09 - press * 0.07 : 0.45 - press * 0.3), it.w.z);
                dummy.rotation.set(0, 0, 0);
                dummy.scale.set(1, 1, 1);
                place(it.mesh);
                const solved = groupDown(s, room, it.w.group);
                setGlow(it.mesh, it.glow, solved ? 1 : down ? 0.75 : 0.12 + 0.08 * Math.sin(clock * 2 + k));
            }
            for (let k = 0; k < dr.length; k += 1) {
                const it = dr[k]!;
                dummy.position.set(it.b.x + it.b.w / 2, it.b.y + it.b.h / 2, it.b.z + it.b.d / 2);
                dummy.rotation.set(0, 0, 0);
                dummy.scale.set(1, 1, 1);
                place(it.mesh);
                setGlow(it.mesh, it.glow, 0.15 + s.realm.doors[k]! * 0.85);
            }
        },
        dispose() {
            for (const it of [...sw, ...dr]) {
                scene.remove(it.mesh);
                it.mesh.geometry.dispose();
            }
            plateMat.dispose();
            doorMat.dispose();
        },
    };
}

/**
 * Courses : borne de départ (pierre levée et anneau de lumière), arrivée (cercle au sol) ; pendant la course, une
 * colonne de lumière s'élève de l'arrivée pour guider Brin.
 */
export function createRaces(scene: THREE.Scene, room: Room): Part {
    const list = room.races ?? [];
    const postMat = runeStoneMaterial('#857c6c', '#ffd27a');
    const beamAmount = uniform(0);
    const beamMat = lightMaterial('#ffe2a0', beamAmount.mul(0.35));
    const ringMat = lightMaterial('#ffe2a0', 0.8);
    const group = new THREE.Group();
    const geos: THREE.BufferGeometry[] = [];
    const starts = list.map((r) => {
        const g = new THREE.CylinderGeometry(0.28, 0.42, 2.4, 6);
        geos.push(g);
        const post = glowing(g, postMat);
        dummy.position.set(r.start.x, r.start.y + 1.2, r.start.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        place(post.mesh);
        const ringGeo = new THREE.TorusGeometry(0.55, 0.04, 8, 48);
        geos.push(ringGeo);
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(r.start.x, r.start.y + 2.8, r.start.z);
        const finishGeo = new THREE.RingGeometry(r.finish.radius - 0.15, r.finish.radius, 64);
        finishGeo.rotateX(-Math.PI / 2);
        geos.push(finishGeo);
        const finish = new THREE.Mesh(finishGeo, ringMat);
        finish.position.set(r.finish.x, r.finish.y + 0.04, r.finish.z);
        const beamGeo = new THREE.CylinderGeometry(r.finish.radius * 0.6, r.finish.radius * 0.9, 40, 32, 1, true);
        beamGeo.translate(0, 20, 0);
        geos.push(beamGeo);
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.copy(finish.position);
        beam.visible = false;
        group.add(post.mesh, ring, finish, beam);
        return { post, ring, beam };
    });
    scene.add(group);
    return {
        update(s, dt, clock) {
            const running = s.realm.race;
            beamAmount.value += ((running >= 0 ? 1 : 0) - beamAmount.value) * Math.min(1, dt * 3);
            for (let k = 0; k < starts.length; k += 1) {
                const it = starts[k]!;
                it.ring.rotation.set(Math.PI / 2 + Math.sin(clock + k) * 0.2, clock * 1.5, 0);
                it.beam.visible = running === k || (running < 0 && beamAmount.value > 0.02);
                setGlow(it.post.mesh, it.post.glow, running === k ? 1 : s.realm.records[k]! > 0 ? 0.6 : 0.25);
            }
        },
        dispose() {
            scene.remove(group);
            for (const g of geos) g.dispose();
            postMat.dispose();
            beamMat.dispose();
            ringMat.dispose();
        },
    };
}
