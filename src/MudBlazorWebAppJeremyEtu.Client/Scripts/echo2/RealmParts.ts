// Rendu des mécaniques du monde ouvert (1/2) : Gouttes de Source et objets de quête, fleurs-rebonds, colonnes d'air,
// câbles (tyroliennes, lianes), écume des courants. Instancié (un appel de dessin par sorte), mis à jour en place à
// chaque image, sans allocation. Matières : RealmLook.ts.

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cableLength, vineEnd } from './Cables.ts';
import { available } from './Interactive.ts';
import type { Point } from './MechanicTypes.ts';
import { airMaterial, bloomMaterial, dropMaterial, postMaterial, ropeMaterial, stalkMaterial } from './RealmLook.ts';
import type { Room } from './Room.ts';
import { spriteCloud } from './Sprites.ts';
import type { State } from './Types.ts';

export interface Part {
    update(s: State, dt: number, clock: number): void;
    dispose(): void;
}

const dummy = new THREE.Object3D();
const springy = (u: number) => (u >= 1 ? 1 : 1 - Math.cos(u * Math.PI * 2.5) * Math.exp(-u * 5) * (1 - u));

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, attrs: string[] = []) {
    const n = Math.max(1, count);
    const values: Record<string, Float32Array> = {};
    for (const a of attrs) {
        values[a] = new Float32Array(n);
        geometry.setAttribute(a, new THREE.InstancedBufferAttribute(values[a], 1));
    }
    const mesh = new THREE.InstancedMesh(geometry, material, n);
    mesh.count = count;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return { mesh, values };
}

const touch = (geometry: THREE.BufferGeometry, name: string) => {
    const a = geometry.getAttribute(name);
    if (a) a.needsUpdate = true;
};

/** Goutte : une larme épaisse à facettes douces (tour), pointe en haut. */
function dropGeometry(): THREE.BufferGeometry {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 28; i += 1) {
        const t = Math.PI * (1 - i / 28);
        pts.push(new THREE.Vector2(0.34 * Math.sin(t) * Math.pow(Math.sin(t / 2), 1.4), 0.5 * Math.cos(t)));
    }
    const g = new THREE.LatheGeometry(pts, 48);
    g.computeVertexNormals();
    return g;
}

/** Objet de quête : une graine dorée (gland), coiffe striée. */
function seedGeometry(): THREE.BufferGeometry {
    const nut = new THREE.SphereGeometry(0.16, 20, 14);
    nut.scale(1, 1.3, 1);
    const cap = new THREE.SphereGeometry(0.18, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.6, 1);
    cap.translate(0, 0.1, 0);
    return mergeGeometries([nut, cap], false) ?? nut;
}

/** Gouttes de Source et objets de quête : flottent, tournent, apparaissent en jaillissant quand leur drapeau se lève. */
export function createCollectibles(scene: THREE.Scene, room: Room): Part {
    const list = room.pickups ?? [];
    const drops = list.flatMap((p, i) => (p.kind === 'drop' ? [i] : []));
    const items = list.flatMap((p, i) => (p.kind === 'item' ? [i] : []));
    const look = dropMaterial();
    const d = instanced(dropGeometry(), look.material, drops.length);
    const seedMat = new THREE.MeshPhysicalNodeMaterial({
        color: '#d9a441',
        roughness: 0.35,
        clearcoat: 0.6,
        sheen: 0.5,
    });
    seedMat.emissive = new THREE.Color('#5a3a08');
    const it = instanced(seedGeometry(), seedMat, items.length);
    const halo = spriteCloud(Math.max(1, drops.length), { color: '#9ff3ea', size: 2.2, additive: true, opacity: 0.55 });
    halo.object.count = drops.length;
    scene.add(d.mesh, it.mesh, halo.object);
    /** Temps depuis l'apparition de chaque objet (-1 : pas encore là) et depuis son ramassage. */
    const born = new Float32Array(list.length).fill(-1);
    const gone = new Float32Array(list.length);
    const place = (
        s: State,
        k: number,
        i: number,
        mesh: THREE.InstancedMesh,
        clock: number,
        dt: number,
        big: number
    ) => {
        const p = list[i]!;
        const here = available(s, p);
        if (here && born[i]! < 0) born[i] = 0;
        if (born[i]! >= 0) born[i]! += dt;
        gone[i] = s.taken[i] ? Math.min(1, gone[i]! + dt * 4) : 0;
        const scale =
            born[i]! < 0 || gone[i]! >= 1 ? 1e-4 : springy(Math.min(1, born[i]! / 0.7)) * (1 - gone[i]! * 0.8);
        dummy.position.set(p.x, p.y + Math.sin(clock * 2 + i) * 0.1 + gone[i]! * 0.8, p.z);
        dummy.rotation.set(0, clock * 1.4 + i, 0);
        dummy.scale.setScalar(scale * big);
        dummy.updateMatrix();
        mesh.setMatrixAt(k, dummy.matrix);
        return scale;
    };
    return {
        update(s, dt, clock) {
            for (let k = 0; k < drops.length; k += 1) {
                const i = drops[k]!;
                const scale = place(s, k, i, d.mesh, clock, dt, 1);
                halo.positions[k * 3] = list[i]!.x;
                halo.positions[k * 3 + 1] = scale > 0.01 ? list[i]!.y : -1e4;
                halo.positions[k * 3 + 2] = list[i]!.z;
            }
            for (let k = 0; k < items.length; k += 1) place(s, k, items[k]!, it.mesh, clock, dt, 1);
            d.mesh.instanceMatrix.needsUpdate = true;
            it.mesh.instanceMatrix.needsUpdate = true;
            halo.touch();
        },
        dispose() {
            scene.remove(d.mesh, it.mesh, halo.object);
            d.mesh.geometry.dispose();
            it.mesh.geometry.dispose();
            look.release();
            look.material.dispose();
            seedMat.dispose();
            halo.dispose();
        },
    };
}

/** Corolle : coupe de pétales ondulés (6 lobes), épaisse au cœur. */
function corollaGeometry(): THREE.BufferGeometry {
    const rings = 10;
    const around = 72;
    const pos: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= rings; j += 1) {
        const t = j / rings;
        for (let i = 0; i <= around; i += 1) {
            const a = (i / around) * Math.PI * 2;
            const lobe = 1 + 0.22 * Math.cos(a * 6) * t;
            const r = t * lobe;
            pos.push(Math.cos(a) * r, 0.28 * t * t - 0.05 + 0.06 * Math.cos(a * 6) * t * t, Math.sin(a) * r);
        }
    }
    for (let j = 0; j < rings; j += 1)
        for (let i = 0; i < around; i += 1) {
            const a = j * (around + 1) + i;
            const b = a + around + 1;
            index.push(a, b, a + 1, a + 1, b, b + 1);
        }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
}

/** Fleurs-rebonds : la corolle s'écrase au rebond puis rebondit, son cœur s'allume ; tige jusqu'au sol. */
export function createBlooms(scene: THREE.Scene, room: Room): Part {
    const list = room.blooms ?? [];
    const corolla = corollaGeometry();
    const mat = bloomMaterial();
    mat.side = THREE.DoubleSide;
    const c = instanced(corolla, mat, list.length, ['glow']);
    const stalkGeo = new THREE.CylinderGeometry(0.09, 0.14, 1, 10);
    stalkGeo.translate(0, -0.5, 0);
    const stalkMat = stalkMaterial();
    const st = instanced(stalkGeo, stalkMat, list.length);
    scene.add(c.mesh, st.mesh);
    const squash = new Float32Array(list.length);
    return {
        update(s, dt, clock) {
            if (s.events.includes('bloom') && s.realm.bloom >= 0) squash[s.realm.bloom] = 1;
            for (let i = 0; i < list.length; i += 1) {
                const b = list[i]!;
                const r = b.radius ?? 0.9;
                squash[i] = Math.max(0, squash[i]! - dt * 2.2);
                const k = squash[i]!;
                const wobble = k > 0 ? Math.sin((1 - k) * Math.PI * 4) * k : 0;
                dummy.position.set(b.x, b.y - 0.12 - wobble * 0.15, b.z);
                dummy.rotation.set(0, i * 1.7 + Math.sin(clock * 0.6 + i) * 0.05, 0);
                dummy.scale.set(
                    r * 1.15 * (1 + wobble * 0.18),
                    r * (1 - wobble * 0.45),
                    r * 1.15 * (1 + wobble * 0.18)
                );
                dummy.updateMatrix();
                c.mesh.setMatrixAt(i, dummy.matrix);
                c.values['glow']![i] = k + (s.realm.chain > 0 && s.realm.bloom === i ? 0.3 : 0);
                dummy.position.set(b.x, b.y - 0.15, b.z);
                dummy.rotation.set(0, 0, Math.sin(clock * 0.9 + i) * 0.03);
                dummy.scale.set(1, 1.6, 1);
                dummy.updateMatrix();
                st.mesh.setMatrixAt(i, dummy.matrix);
            }
            c.mesh.instanceMatrix.needsUpdate = true;
            st.mesh.instanceMatrix.needsUpdate = true;
            touch(corolla, 'glow');
        },
        dispose() {
            scene.remove(c.mesh, st.mesh);
            corolla.dispose();
            stalkGeo.dispose();
            mat.dispose();
            stalkMat.dispose();
        },
    };
}

/** Colonnes d'air : voile en spirale, feuilles et graines qui montent, socle de pierre à l'évent. */
export function createUpdrafts(scene: THREE.Scene, room: Room): Part {
    const list = room.updrafts ?? [];
    const group = new THREE.Group();
    const veil = airMaterial();
    const geos: THREE.BufferGeometry[] = [];
    for (const u of list) {
        const g = new THREE.CylinderGeometry(u.radius, u.radius * 0.75, u.height, 40, 1, true);
        g.translate(0, u.height / 2, 0);
        geos.push(g);
        const m = new THREE.Mesh(g, veil);
        m.position.set(u.x, u.y, u.z);
        m.renderOrder = 2;
        group.add(m);
    }
    const PER = 28;
    const motes = spriteCloud(Math.max(1, list.length * PER), {
        color: '#f4ffe8',
        perSize: true,
        additive: true,
        opacity: 0.8,
    });
    for (let i = 0; i < list.length * PER; i += 1) motes.sizes![i] = 0.08 + (i % 5) * 0.03;
    group.add(motes.object);
    scene.add(group);
    return {
        update(_s, _dt, clock) {
            for (let k = 0; k < list.length; k += 1) {
                const u = list[k]!;
                for (let j = 0; j < PER; j += 1) {
                    const i = k * PER + j;
                    const seed = (j * 0.618) % 1;
                    const y = ((seed + clock * 0.12 * ((u.lift ?? 7) / 7)) % 1) * u.height;
                    const a = seed * 40 + clock * 1.8;
                    const r = u.radius * (0.25 + 0.6 * ((j * 0.37) % 1));
                    motes.positions[i * 3] = u.x + Math.cos(a) * r;
                    motes.positions[i * 3 + 1] = u.y + y;
                    motes.positions[i * 3 + 2] = u.z + Math.sin(a) * r;
                }
            }
            motes.touch();
        },
        dispose() {
            scene.remove(group);
            for (const g of geos) g.dispose();
            veil.dispose();
            motes.dispose();
        },
    };
}

/** Oriente l'objet factice de a vers b (axe y du cylindre), longueur `len`. */
function between(a: Point, b: Point, radius = 1): void {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz) || 1e-4;
    dummy.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    dummy.quaternion.setFromUnitVectors(UP, TMP.set(dx / len, dy / len, dz / len));
    dummy.scale.set(radius, len, radius);
    dummy.updateMatrix();
}
const UP = new THREE.Vector3(0, 1, 0);
const TMP = new THREE.Vector3();

/** Câbles : corde tendue entre deux poteaux (tyrolienne), liane en segments qui suit la main de Brin (liane). */
export function createCables(scene: THREE.Scene, room: Room): Part {
    const list = room.cables ?? [];
    const SEG = 14;
    const unit = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    const rope = ropeMaterial(false);
    const vine = ropeMaterial(true);
    const zips = list.flatMap((c, i) => (c.kind === 'zip' ? [i] : []));
    const vines = list.flatMap((c, i) => (c.kind === 'vine' ? [i] : []));
    const z = instanced(unit.clone(), rope, zips.length);
    const v = instanced(unit.clone(), vine, vines.length * SEG);
    const postGeo = new THREE.CylinderGeometry(0.16, 0.2, 4, 10);
    postGeo.translate(0, -2 + 0.3, 0);
    const posts = instanced(postGeo, postMaterial(), zips.length * 2);
    zips.forEach((ci, k) => {
        const c = list[ci]!;
        between(c.a, c.b, 0.045);
        z.mesh.setMatrixAt(k, dummy.matrix);
        for (const [j, end] of [c.a, c.b].entries()) {
            dummy.position.set(end.x, end.y, end.z);
            dummy.quaternion.identity();
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            posts.mesh.setMatrixAt(k * 2 + j, dummy.matrix);
        }
    });
    scene.add(z.mesh, v.mesh, posts.mesh);
    const end: Point = { x: 0, y: 0, z: 0 };
    const p0: Point = { x: 0, y: 0, z: 0 };
    const p1: Point = { x: 0, y: 0, z: 0 };
    return {
        update(s, _dt, clock) {
            for (let k = 0; k < vines.length; k += 1) {
                const i = vines[k]!;
                const c = list[i]!;
                vineEnd(s, room, i, end);
                if (s.realm.ride !== i) {
                    end.x += Math.sin(clock * 0.7 + i) * 0.25;
                    end.z += Math.cos(clock * 0.53 + i) * 0.18;
                }
                const len = cableLength(c);
                for (let j = 0; j < SEG; j += 1) {
                    const t0 = j / SEG;
                    const t1 = (j + 1) / SEG;
                    // Légère courbe : la liane pend un peu entre l'attache et le bout.
                    p0.x = c.a.x + (end.x - c.a.x) * t0;
                    p0.y = c.a.y + (end.y - c.a.y) * t0 - Math.sin(t0 * Math.PI) * 0.06 * len;
                    p0.z = c.a.z + (end.z - c.a.z) * t0;
                    p1.x = c.a.x + (end.x - c.a.x) * t1;
                    p1.y = c.a.y + (end.y - c.a.y) * t1 - Math.sin(t1 * Math.PI) * 0.06 * len;
                    p1.z = c.a.z + (end.z - c.a.z) * t1;
                    between(p0, p1, 0.06 - t0 * 0.02);
                    v.mesh.setMatrixAt(k * SEG + j, dummy.matrix);
                }
            }
            v.mesh.instanceMatrix.needsUpdate = true;
        },
        dispose() {
            scene.remove(z.mesh, v.mesh, posts.mesh);
            unit.dispose();
            z.mesh.geometry.dispose();
            v.mesh.geometry.dispose();
            postGeo.dispose();
            rope.dispose();
            vine.dispose();
            (posts.mesh.material as THREE.Material).dispose();
        },
    };
}

/** Place (0 à 1) d'un flocon parti de `x`, emporté à la vitesse `v` dans une étendue `size`. */
const drift = (x: number, clock: number, v: number, size: number) => (((x + (clock * v) / size) % 1) + 1) % 1;

/** Écume des courants d'eau (et bulles des jets) : des flocons qui filent avec l'eau. */
export function createCurrents(scene: THREE.Scene, room: Room): Part {
    const list = room.currents ?? [];
    const counts = list.map((c) => Math.round(Math.min(160, Math.max(10, c.w * c.d * 1.2))));
    const total = counts.reduce((a, b) => a + b, 0);
    const foam = spriteCloud(Math.max(1, total), { color: '#f2fbff', perSize: true, opacity: 0.75 });
    for (let i = 0; i < total; i += 1) foam.sizes![i] = 0.1 + (i % 7) * 0.025;
    scene.add(foam.object);
    return {
        update(_s, _dt, clock) {
            let i = 0;
            for (let k = 0; k < list.length; k += 1) {
                const c = list[k]!;
                const jet = (c.flowY ?? 0) > 0;
                for (let j = 0; j < counts[k]!; j += 1, i += 1) {
                    const sx = (j * 0.7548) % 1;
                    const sz = (j * 0.5698) % 1;
                    foam.positions[i * 3] = c.x + drift(sx, clock, c.flowX, c.w) * c.w;
                    foam.positions[i * 3 + 2] = c.z + drift(sz, clock, c.flowZ, c.d) * c.d;
                    foam.positions[i * 3 + 1] = jet
                        ? c.y + drift(sx * 0.37 + sz, clock, c.flowY!, c.h) * c.h
                        : c.y + c.h + 0.03;
                }
            }
            foam.touch();
        },
        dispose() {
            scene.remove(foam.object);
            foam.dispose();
        },
    };
}
