// Rendu du monde qui réagit (WebGPU, TSL ; formes et matières dans PlayKit.ts) : cosses et coques qui s'écrasent et
// éclatent en débris et en poussière, buissons qui frissonnent (feuilles qui volent) et leurs baies, fleurs-interrupteurs
// qui s'ouvrent pendant un défi, nénuphars qui plongent sous Brin, tronc flottant et radeau qui tanguent.
// Tout est lu dans l'état de la simulation (rien n'est décidé ici) ; une instance par objet et un appel de dessin par
// sorte ; aucune allocation par image (temporaires du module, tampons écrits en place).

import * as THREE from 'three/webgpu';
import * as kit from './PlayKit.ts';
import type { Cache, Room, Solid } from './Room.ts';
import { spriteCloud } from './Sprites.ts';
import type { State } from './Types.ts';

export interface PlayView {
    update(state: State, time: number, dt: number): void;
    dispose(): void;
}

/** Durée de l'écrasement d'une cosse avant qu'elle éclate (s). */
const CRUSH = 0.14;
const DEBRIS = 128;
const PUFFS = 192;
const PETALS = 7;

const HUSK = new THREE.Color('#9a6a3c');
const SHELL = new THREE.Color('#6a4628');
const GOLD = new THREE.Color('#f0c24a');
const DUST = new THREE.Color('#cdb48a');
const LEAF = new THREE.Color('#5f8f34');
const DEW = new THREE.Color('#7ef7ff');

const dummy = new THREE.Object3D();
const tint = new THREE.Color();

const hide = (mesh: THREE.InstancedMesh, i: number) => {
    dummy.position.set(0, -500, 0);
    dummy.scale.setScalar(1e-4);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
};

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], count: number) {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
    mesh.count = count;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return mesh;
}

/** Débris et poussière : petites particules à durée de vie, écrites en place. */
function createBursts(group: THREE.Group) {
    const debrisMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, side: THREE.DoubleSide });
    const debris = instanced(kit.debrisGeometry(), debrisMat, DEBRIS);
    const d = {
        p: new Float32Array(DEBRIS * 3),
        v: new Float32Array(DEBRIS * 3),
        life: new Float32Array(DEBRIS),
        floor: new Float32Array(DEBRIS),
        spin: new Float32Array(DEBRIS),
    };
    let nextDebris = 0;
    const puffs = spriteCloud(PUFFS, { perSize: true, perTint: true });
    const q = {
        v: new Float32Array(PUFFS * 3),
        life: new Float32Array(PUFFS),
        max: new Float32Array(PUFFS),
        grow: new Float32Array(PUFFS),
        rgba: new Float32Array(PUFFS * 4),
    };
    let nextPuff = 0;
    // La couleur par instance doit exister avant la première image (le matériau la prend alors en compte).
    for (let i = 0; i < DEBRIS; i += 1) {
        hide(debris, i);
        debris.setColorAt(i, HUSK);
    }
    group.add(debris, puffs.object);
    let seed = 7;
    const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    };

    function puff(
        x: number,
        y: number,
        z: number,
        speed: number,
        life: number,
        size: number,
        c: THREE.Color,
        alpha: number
    ) {
        const i = nextPuff;
        nextPuff = (nextPuff + 1) % PUFFS;
        const a = rand() * Math.PI * 2;
        puffs.positions[i * 3] = x;
        puffs.positions[i * 3 + 1] = y;
        puffs.positions[i * 3 + 2] = z;
        q.v[i * 3] = Math.cos(a) * speed * (0.4 + rand());
        q.v[i * 3 + 1] = speed * (0.3 + rand() * 0.8);
        q.v[i * 3 + 2] = Math.sin(a) * speed * (0.4 + rand());
        q.life[i] = q.max[i] = life;
        q.grow[i] = size;
        q.rgba[i * 4] = c.r;
        q.rgba[i * 4 + 1] = c.g;
        q.rgba[i * 4 + 2] = c.b;
        q.rgba[i * 4 + 3] = alpha;
    }

    function chips(x: number, y: number, z: number, n: number, c: THREE.Color, floor: number) {
        for (let k = 0; k < n; k += 1) {
            const i = nextDebris;
            nextDebris = (nextDebris + 1) % DEBRIS;
            const a = (k / n) * Math.PI * 2 + rand() * 0.6;
            const out = 2.2 + rand() * 2.2;
            d.p[i * 3] = x;
            d.p[i * 3 + 1] = y + rand() * 0.6;
            d.p[i * 3 + 2] = z;
            d.v[i * 3] = Math.cos(a) * out;
            d.v[i * 3 + 1] = 3.5 + rand() * 3.5;
            d.v[i * 3 + 2] = Math.sin(a) * out;
            d.life[i] = 1.1 + rand() * 0.6;
            d.floor[i] = floor;
            d.spin[i] = (rand() - 0.5) * 18;
            tint.copy(c).offsetHSL(0, 0, (rand() - 0.5) * 0.12);
            debris.setColorAt(i, tint);
        }
        if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
    }

    function update(dt: number, time: number) {
        for (let i = 0; i < DEBRIS; i += 1) {
            if (d.life[i]! <= 0) continue;
            d.life[i] = d.life[i]! - dt;
            if (d.life[i]! <= 0) {
                hide(debris, i);
                continue;
            }
            const o = i * 3;
            d.v[o + 1] = d.v[o + 1]! - 16 * dt;
            for (let k = 0; k < 3; k += 1) d.p[o + k] = d.p[o + k]! + d.v[o + k]! * dt;
            if (d.p[o + 1]! < d.floor[i]!) {
                // Rebond mou sur le sol, puis il glisse et s'arrête.
                d.p[o + 1] = d.floor[i]!;
                d.v[o + 1] = Math.abs(d.v[o + 1]!) * 0.25;
                d.v[o] = d.v[o]! * 0.5;
                d.v[o + 2] = d.v[o + 2]! * 0.5;
                d.spin[i] = d.spin[i]! * 0.5;
            }
            dummy.position.set(d.p[o]!, d.p[o + 1]!, d.p[o + 2]!);
            dummy.rotation.set(time * d.spin[i]!, i, time * d.spin[i]! * 0.7);
            dummy.scale.setScalar(Math.min(1, d.life[i]! * 3));
            dummy.updateMatrix();
            debris.setMatrixAt(i, dummy.matrix);
        }
        debris.instanceMatrix.needsUpdate = true;
        const tints = puffs.tints!;
        const sizes = puffs.sizes!;
        for (let i = 0; i < PUFFS; i += 1) {
            const o = i * 3;
            if (q.life[i]! <= 0) {
                tints[i * 4 + 3] = 0;
                continue;
            }
            q.life[i] = q.life[i]! - dt;
            const u = 1 - Math.max(0, q.life[i]!) / q.max[i]!;
            const drag = Math.exp(-dt * 3);
            for (let k = 0; k < 3; k += 1) {
                q.v[o + k] = q.v[o + k]! * drag;
                puffs.positions[o + k] = puffs.positions[o + k]! + q.v[o + k]! * dt;
            }
            q.v[o + 1] = q.v[o + 1]! - 1.2 * dt;
            sizes[i] = q.grow[i]! * (0.4 + u);
            for (let k = 0; k < 3; k += 1) tints[i * 4 + k] = q.rgba[i * 4 + k]!;
            tints[i * 4 + 3] = q.rgba[i * 4 + 3]! * (1 - u) * Math.min(1, u * 8);
        }
        puffs.touch();
    }

    return {
        chips,
        puff,
        update,
        dispose() {
            debris.geometry.dispose();
            debrisMat.dispose();
            debris.dispose();
            puffs.dispose();
        },
    };
}

type Bursts = ReturnType<typeof createBursts>;

/** Cosses et coques : intactes à leur place, écrasées un instant, puis elles éclatent. */
function createPods(group: THREE.Group, room: Room, bursts: Bursts) {
    const caches = room.caches ?? [];
    const kinds = { husk: [] as number[], shell: [] as number[], golden: [] as number[] };
    caches.forEach((c, i) => {
        if (c.solid === undefined) return;
        kinds[c.golden ? 'golden' : c.kind === 'shell' ? 'shell' : 'husk'].push(i);
    });
    const huskGeometry = kit.huskGeometry();
    const shellGeometry = kit.shellGeometry();
    const mats = [kit.huskMaterial(), kit.shellMaterial(), kit.goldenMaterial()];
    const meshes = [
        { mesh: instanced(huskGeometry, mats[0]!, kinds.husk.length), list: kinds.husk, color: HUSK },
        { mesh: instanced(shellGeometry, mats[1]!, kinds.shell.length), list: kinds.shell, color: SHELL },
        { mesh: instanced(huskGeometry, mats[2]!, kinds.golden.length), list: kinds.golden, color: GOLD },
    ];
    for (const m of meshes) group.add(m.mesh);
    /** Taille de chaque boîte (elle part sous le monde une fois cassée). */
    const size = caches.map((c) => {
        const b = c.solid === undefined ? null : room.solids[c.solid]!;
        return { w: b?.w ?? 1, h: b?.h ?? 1, yaw: (c.x * 7.3 + c.z * 3.1) % (Math.PI * 2) };
    });
    const before = new Float32Array(caches.length);

    function burst(c: Cache, i: number, color: THREE.Color) {
        const s = size[i]!;
        bursts.chips(c.x, c.y + s.h * 0.4, c.z, c.kind === 'shell' ? 12 : 9, color, c.y);
        for (let k = 0; k < 10; k += 1) bursts.puff(c.x, c.y + 0.3, c.z, 2.4, 0.7, 0.9, DUST, 0.55);
        if (c.golden) for (let k = 0; k < 14; k += 1) bursts.puff(c.x, c.y + 0.6, c.z, 4, 0.9, 0.35, GOLD, 0.9);
    }

    return {
        update(s: State, time: number) {
            for (let m = 0; m < meshes.length; m += 1) {
                const { mesh, list, color } = meshes[m]!;
                for (let k = 0; k < list.length; k += 1) {
                    const i = list[k]!;
                    const c = caches[i]!;
                    const open = s.caches[i]?.open ?? 0;
                    if (open > 0 && before[i] === 0) burst(c, i, color);
                    before[i] = open;
                    if (open >= CRUSH) {
                        hide(mesh, k);
                        continue;
                    }
                    const u = open / CRUSH;
                    const sz = size[i]!;
                    // Intacte : elle respire à peine ; écrasée : basse et large, juste avant d'éclater.
                    const breathe = open > 0 ? 0 : Math.sin(time * 2 + i) * 0.015;
                    dummy.position.set(c.x, c.y, c.z);
                    dummy.rotation.set(0, sz.yaw, 0);
                    dummy.scale.set(
                        sz.w * (1 + u * 0.35 + breathe),
                        sz.h * (1 - u * 0.45 - breathe),
                        sz.w * (1 + u * 0.35 + breathe)
                    );
                    dummy.updateMatrix();
                    mesh.setMatrixAt(k, dummy.matrix);
                }
                mesh.instanceMatrix.needsUpdate = true;
            }
        },
        dispose() {
            huskGeometry.dispose();
            shellGeometry.dispose();
            for (const m of mats) m.dispose();
            for (const m of meshes) m.mesh.dispose();
        },
    };
}

/** Buissons qui frissonnent quand on les frappe (et leurs baies, tant qu'ils cachent un éclat). */
function createBushes(group: THREE.Group, room: Room, bursts: Bursts) {
    const caches = room.caches ?? [];
    const list = caches.map((c, i) => (c.kind === 'bush' ? i : -1)).filter((i) => i >= 0);
    const geometry = kit.bushGeometry();
    const shake = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, list.length)), 1);
    shake.setUsage(THREE.DynamicDrawUsage);
    const phase = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, list.length)), 1);
    geometry.setAttribute('shake', shake);
    geometry.setAttribute('phase', phase);
    const material = kit.bushMaterial();
    const mesh = instanced(geometry, material, list.length);
    const loot = new Set((room.pickups ?? []).map((p) => p.inside ?? -1));
    const berried = list.filter((i) => loot.has(i));
    const berryGeometry = new THREE.SphereGeometry(0.07, 10, 8);
    const berryMat = kit.berryMaterial();
    const berries = instanced(berryGeometry, berryMat, berried.length * 3);
    berries.castShadow = false;
    list.forEach((i, k) => {
        const c = caches[i]!;
        phase.setX(k, i * 1.7);
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, i * 2.1, 0);
        dummy.scale.set(1.05, 0.95 + (i % 3) * 0.08, 1.05);
        dummy.updateMatrix();
        mesh.setMatrixAt(k, dummy.matrix);
    });
    group.add(mesh, berries);
    const before = new Float32Array(caches.length);
    /** Trois baies autour du buisson n° i (cachette), tant qu'il n'a pas été ouvert. */
    function placeBerries(s: State, i: number, k: number, time: number) {
        const c = caches[i]!;
        const opened = (s.caches[i]?.open ?? 0) > 0;
        for (let n = 0; n < 3; n += 1) {
            if (opened) {
                hide(berries, k * 3 + n);
                continue;
            }
            const a = i * 2.1 + n * 2.1;
            const y = c.y + 0.55 + n * 0.12 + Math.sin(time * 2 + n) * 0.01;
            dummy.position.set(c.x + Math.cos(a) * 0.5, y, c.z + Math.sin(a) * 0.5);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(1);
            dummy.updateMatrix();
            berries.setMatrixAt(k * 3 + n, dummy.matrix);
        }
    }
    return {
        update(s: State, time: number) {
            for (let k = 0; k < list.length; k += 1) {
                const i = list[k]!;
                const st = s.caches[i];
                const v = st ? Math.min(1, st.shake / 0.6) : 0;
                if (v > before[i]! + 0.3) {
                    const c = caches[i]!;
                    for (let n = 0; n < 8; n += 1) bursts.puff(c.x, c.y + 0.7, c.z, 2.2, 1.1, 0.16, LEAF, 0.95);
                }
                before[i] = v;
                shake.setX(k, v);
            }
            shake.needsUpdate = true;
            for (let k = 0; k < berried.length; k += 1) placeBerries(s, berried[k]!, k, time);
            berries.instanceMatrix.needsUpdate = true;
        },
        dispose() {
            geometry.dispose();
            material.dispose();
            mesh.dispose();
            berryGeometry.dispose();
            berryMat.dispose();
            berries.dispose();
        },
    };
}

/** Fleurs-interrupteurs : mi-ouvertes au repos, grandes ouvertes pendant le défi, refermées après un échec. */
function createFlowers(group: THREE.Group, room: Room, bursts: Bursts) {
    const trials = room.trials ?? [];
    const petalGeometry = kit.petalGeometry();
    const petalMat = kit.petalMaterial();
    const petals = instanced(petalGeometry, petalMat, trials.length * PETALS);
    const heartGeometry = new THREE.SphereGeometry(0.16, 16, 12);
    const heartMat = kit.heartMaterial();
    const hearts = instanced(heartGeometry, heartMat, trials.length);
    const stemGeometry = new THREE.CylinderGeometry(0.035, 0.06, 1, 8);
    stemGeometry.translate(0, 0.5, 0);
    const stemMat = kit.stemMaterial();
    const stems = instanced(stemGeometry, stemMat, trials.length);
    trials.forEach((t, k) => {
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, 0, 0.06);
        dummy.scale.set(1, 0.95, 1);
        dummy.updateMatrix();
        stems.setMatrixAt(k, dummy.matrix);
    });
    group.add(petals, hearts, stems);
    const openness = new Float32Array(trials.length).fill(0.6);
    const before = new Float32Array(trials.length);
    return {
        update(s: State, time: number, dt: number) {
            for (let k = 0; k < trials.length; k += 1) {
                const t = trials[k]!;
                const st = s.trials[k]!;
                const goal =
                    st.left > 0 ? 1.45 : st.rest > 0 ? 0.15 : st.won ? 1.2 : 0.75 + Math.sin(time * 1.5 + k) * 0.08;
                openness[k] = openness[k]! + (goal - openness[k]!) * (1 - Math.exp(-dt * 6));
                if (st.left > 0 && before[k] === 0)
                    for (let n = 0; n < 18; n += 1) bursts.puff(t.x, t.y + 1, t.z, 3, 0.8, 0.22, DEW, 1);
                before[k] = st.left;
                const spin = st.left > 0 ? time * 1.2 : time * 0.2;
                const top = t.y + 0.95;
                for (let n = 0; n < PETALS; n += 1) {
                    dummy.position.set(t.x + 0.06, top, t.z);
                    dummy.rotation.set(-(Math.PI / 2 - openness[k]!), spin + (n / PETALS) * Math.PI * 2, 0, 'YXZ');
                    dummy.scale.setScalar(1);
                    dummy.updateMatrix();
                    petals.setMatrixAt(k * PETALS + n, dummy.matrix);
                }
                dummy.position.set(t.x + 0.06, top + 0.02, t.z);
                dummy.rotation.set(0, 0, 0);
                dummy.scale.setScalar(st.left > 0 ? 1.25 + Math.sin(time * 9) * 0.1 : 1);
                dummy.updateMatrix();
                hearts.setMatrixAt(k, dummy.matrix);
            }
            petals.instanceMatrix.needsUpdate = true;
            hearts.instanceMatrix.needsUpdate = true;
        },
        dispose() {
            for (const g of [petalGeometry, heartGeometry, stemGeometry]) g.dispose();
            for (const m of [petalMat, heartMat, stemMat]) m.dispose();
            for (const m of [petals, hearts, stems]) m.dispose();
        },
    };
}

/** Plateformes vivantes : nénuphars (qui plongent et penchent vers Brin), tronc flottant et radeau qui tanguent. */
function createLives(group: THREE.Group, room: Room) {
    const lives = room.lives ?? [];
    const solidOf = (i: number): Solid => room.solids[lives[i]!.solid]!;
    const pads = lives.map((_, i) => i).filter((i) => solidOf(i).kind === 'pad');
    const logs = lives.map((_, i) => i).filter((i) => solidOf(i).kind === 'drift');
    const rafts = lives.map((_, i) => i).filter((i) => solidOf(i).kind === 'raft');
    const padGeometry = kit.padGeometry();
    const padMat = kit.padMaterial();
    const padMesh = instanced(padGeometry, padMat, pads.length);
    padMesh.castShadow = false;
    const logGeometry = kit.logGeometry();
    const raftGeometry = kit.raftGeometry();
    const bark = kit.barkMaterial();
    const rings = kit.ringsMaterial();
    const logMesh = instanced(logGeometry, [bark, rings, rings], logs.length);
    const raftMesh = instanced(raftGeometry, bark, rafts.length);
    group.add(padMesh, logMesh, raftMesh);
    /** Tronc (rond : hauteur = largeur en z) ou radeau (plat) : à sa boîte, il tangue et flotte un peu. */
    function sway(mesh: THREE.InstancedMesh, list: number[], roll: number, round: boolean, time: number) {
        for (let k = 0; k < list.length; k += 1) {
            const i = list[k]!;
            const b = solidOf(i);
            const hy = round ? b.d : b.h;
            const bob = Math.sin(time * 1.7 + i) * 0.015;
            dummy.position.set(b.x + b.w / 2, b.y + b.h - hy / 2 + bob, b.z + b.d / 2);
            dummy.rotation.set(Math.sin(time * 1.3 + i) * roll, 0, Math.sin(time * 0.9 + i * 2) * roll * 0.3);
            dummy.scale.set(b.w, hy, b.d);
            dummy.updateMatrix();
            mesh.setMatrixAt(k, dummy.matrix);
        }
    }
    return {
        update(s: State, time: number) {
            for (let k = 0; k < pads.length; k += 1) {
                const i = pads[k]!;
                const b = solidOf(i);
                const cx = b.x + b.w / 2;
                const cz = b.z + b.d / 2;
                const sink = (s.lives[i] ?? 0) / 0.3;
                // Il penche vers Brin quand il s'enfonce sous son poids.
                const dx = s.x - cx;
                const dz = s.z - cz;
                const len = Math.hypot(dx, dz) || 1;
                const tilt = Math.min(0.07, sink * 0.07);
                dummy.position.set(cx, b.y + b.h + Math.sin(time * 1.1 + i) * 0.01, cz);
                dummy.rotation.set((dz / len) * tilt, i * 2.4, (-dx / len) * tilt, 'XZY');
                dummy.scale.set(b.w + 0.1, 1, b.d + 0.1);
                dummy.updateMatrix();
                padMesh.setMatrixAt(k, dummy.matrix);
            }
            padMesh.instanceMatrix.needsUpdate = true;
            sway(logMesh, logs, 0.045, true, time);
            sway(raftMesh, rafts, 0.02, false, time);
            logMesh.instanceMatrix.needsUpdate = true;
            raftMesh.instanceMatrix.needsUpdate = true;
        },
        dispose() {
            for (const g of [padGeometry, logGeometry, raftGeometry]) g.dispose();
            for (const m of [padMat, bark, rings]) m.dispose();
            for (const m of [padMesh, logMesh, raftMesh]) m.dispose();
        },
    };
}

export function createPlayView(scene: THREE.Scene, room: Room): PlayView {
    const group = new THREE.Group();
    const bursts = createBursts(group);
    const pods = createPods(group, room, bursts);
    const bushes = createBushes(group, room, bursts);
    const flowers = createFlowers(group, room, bursts);
    const lives = createLives(group, room);
    scene.add(group);
    return {
        update(s, time, dt) {
            pods.update(s, time);
            bushes.update(s, time);
            flowers.update(s, time, dt);
            lives.update(s, time);
            bursts.update(dt, time);
        },
        dispose() {
            scene.remove(group);
            for (const part of [bursts, pods, bushes, flowers, lives]) part.dispose();
        },
    };
}
