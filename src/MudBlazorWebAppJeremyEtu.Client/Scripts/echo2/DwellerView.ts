// Rendu des habitants du monde ouvert : quatre espèces originales faites de formes simples et de matières riches
// (CreatureLook.ts) — le moussin (boule de mousse aux grands yeux, pousse sur la tête), le galet (vieux caillou aux
// lunettes de lichen, canne), le flûtiau (oiseau-roseau perché sur de longues pattes), le lanternier (bogue de
// châtaigne qui luit de l'intérieur, lanterne au bout d'un bâton). Ils respirent, suivent Brin du regard, sautillent
// en parlant, marchent pendant une escorte ; une goutte de lumière au-dessus de la tête annonce une quête (ambre) ou
// une quête à rendre (vert d'eau).

import * as THREE from 'three/webgpu';
import {
    eyeMaterial,
    featherMaterial,
    huskLanternMaterial,
    mossMaterial,
    pebbleMaterial,
    plainMaterial,
} from './CreatureLook.ts';
import type { Dweller } from './MechanicTypes.ts';
import { lightMaterial } from './RealmLook.ts';
import type { Part } from './RealmParts.ts';
import type { Room } from './Room.ts';

type Species = Dweller['species'];

interface Kit {
    materials: Record<string, THREE.Material>;
    geometries: THREE.BufferGeometry[];
}

function mesh(kit: Kit, g: THREE.BufferGeometry, material: string, x = 0, y = 0, z = 0): THREE.Mesh {
    kit.geometries.push(g);
    const m = new THREE.Mesh(g, kit.materials[material]);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
}

/** Deux yeux (regard vers +z), à la hauteur `y`, écartés de `gap`, de rayon `r`. */
function eyes(kit: Kit, body: THREE.Object3D, y: number, z: number, gap: number, r: number, material = 'eye'): void {
    for (const side of [-1, 1]) body.add(mesh(kit, new THREE.SphereGeometry(r, 18, 14), material, side * gap, y, z));
}

function moussin(kit: Kit, body: THREE.Object3D): number {
    const ball = mesh(kit, new THREE.SphereGeometry(0.42, 32, 24), 'moss', 0, 0.42, 0);
    ball.scale.set(1, 0.92, 1);
    body.add(ball);
    eyes(kit, body, 0.55, 0.33, 0.14, 0.1);
    for (const [a, s] of [
        [0.4, 1],
        [-0.5, 0.8],
    ] as const) {
        const leaf = mesh(kit, new THREE.SphereGeometry(0.16, 12, 8), 'leaf', Math.sin(a) * 0.08, 0.86, 0);
        leaf.scale.set(0.35 * s, 0.12, 1 * s);
        leaf.rotation.set(0.5, a, 0);
        body.add(leaf);
    }
    for (const side of [-1, 1])
        body.add(mesh(kit, new THREE.SphereGeometry(0.09, 10, 8), 'root', side * 0.18, 0.04, 0.12));
    return 1.05;
}

function galet(kit: Kit, body: THREE.Object3D): number {
    const rock = mesh(kit, new THREE.IcosahedronGeometry(0.5, 3), 'pebble', 0, 0.48, 0);
    rock.scale.set(1.05, 0.95, 0.9);
    body.add(rock);
    eyes(kit, body, 0.62, 0.38, 0.16, 0.08);
    for (const side of [-1, 1]) {
        const ring = mesh(kit, new THREE.TorusGeometry(0.12, 0.025, 8, 24), 'lichen', side * 0.16, 0.62, 0.43);
        body.add(ring);
    }
    const tuft = mesh(kit, new THREE.SphereGeometry(0.2, 12, 8), 'moss', 0, 0.38, 0.42);
    tuft.scale.set(1.3, 0.4, 0.5);
    body.add(tuft);
    const cane = mesh(kit, new THREE.CylinderGeometry(0.03, 0.035, 0.9, 8), 'root', 0.55, 0.45, 0.15);
    cane.rotation.z = 0.15;
    body.add(cane);
    return 1.1;
}

function flutiau(kit: Kit, body: THREE.Object3D): number {
    for (const side of [-1, 1])
        body.add(mesh(kit, new THREE.CylinderGeometry(0.025, 0.03, 0.95, 6), 'beak', side * 0.1, 0.47, 0));
    const torso = mesh(kit, new THREE.SphereGeometry(0.3, 24, 16), 'feather', 0, 1.1, 0);
    torso.scale.set(0.85, 0.8, 1.2);
    body.add(torso);
    const neck = mesh(kit, new THREE.CylinderGeometry(0.06, 0.09, 0.45, 10), 'feather', 0, 1.45, 0.18);
    neck.rotation.x = 0.35;
    body.add(neck);
    body.add(mesh(kit, new THREE.SphereGeometry(0.15, 18, 12), 'feather', 0, 1.7, 0.27));
    eyes(kit, body, 1.74, 0.36, 0.08, 0.05);
    const beak = mesh(kit, new THREE.ConeGeometry(0.05, 0.38, 10), 'beak', 0, 1.68, 0.55);
    beak.rotation.x = Math.PI / 2;
    body.add(beak);
    for (const k of [-1, 0, 1]) {
        const reed = mesh(kit, new THREE.ConeGeometry(0.018, 0.32, 6), 'leaf', k * 0.05, 1.9, 0.2 - Math.abs(k) * 0.04);
        reed.rotation.set(-0.4, 0, k * 0.3);
        body.add(reed);
    }
    return 2.1;
}

function lanternier(kit: Kit, body: THREE.Object3D): number {
    const husk = mesh(kit, new THREE.IcosahedronGeometry(0.45, 4), 'husk', 0, 0.5, 0);
    husk.scale.set(1, 1.05, 1);
    body.add(husk);
    eyes(kit, body, 0.62, 0.36, 0.14, 0.085, 'eyeWarm');
    const hat = mesh(kit, new THREE.ConeGeometry(0.32, 0.25, 16), 'leaf', 0, 1.02, 0);
    body.add(hat);
    const stick = mesh(kit, new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), 'root', 0.48, 0.75, 0.1);
    stick.rotation.z = -0.35;
    body.add(stick);
    body.add(mesh(kit, new THREE.SphereGeometry(0.11, 14, 10), 'flame', 0.72, 1.2, 0.1));
    return 1.4;
}

const BUILD: Record<Species, (kit: Kit, body: THREE.Object3D) => number> = { moussin, galet, flutiau, lanternier };

/** Habitants : un groupe par habitant (ils sont peu nombreux), matières partagées. */
export function createDwellers(scene: THREE.Scene, room: Room): Part {
    const list = room.dwellers ?? [];
    const kit: Kit = {
        materials: {
            moss: mossMaterial('#2f5a22', '#8fbf52'),
            leaf: plainMaterial('#4f8a2c', 0.5),
            root: plainMaterial('#4a3524', 0.85),
            pebble: pebbleMaterial(),
            lichen: plainMaterial('#c9c46a', 0.6),
            feather: featherMaterial(),
            beak: plainMaterial('#e08a2c', 0.4),
            husk: huskLanternMaterial(),
            flame: lightMaterial('#ffc46a', 1),
            eye: eyeMaterial('#3a6a3a'),
            eyeWarm: eyeMaterial('#ffb347', 2.5),
            questNew: lightMaterial('#ffbf5a', 0.9),
            questReady: lightMaterial('#7ff3d8', 0.9),
        },
        geometries: [],
    };
    const marker = new THREE.OctahedronGeometry(0.16, 0);
    marker.scale(1, 1.6, 1);
    kit.geometries.push(marker);
    /** La goutte de lumière au-dessus de la tête : quête à prendre (ambre) ou à rendre (vert d'eau). */
    const showSign = (
        it: { d: Dweller; sign: THREE.Mesh; height: number },
        stage: number,
        talking: boolean,
        clock: number
    ) => {
        const show = !!it.d.quest && (stage === 0 || stage === 2) && !talking;
        it.sign.visible = show;
        if (!show) return;
        it.sign.material = kit.materials[stage === 2 ? 'questReady' : 'questNew']!;
        it.sign.position.y = it.height + 0.55 + Math.sin(clock * 2.5) * 0.08;
        it.sign.rotation.y = clock * 1.6;
    };
    const items = list.map((d) => {
        const root = new THREE.Group();
        const body = new THREE.Group();
        root.add(body);
        const height = BUILD[d.species](kit, body);
        const sign = new THREE.Mesh(marker, kit.materials['questNew']);
        sign.position.y = height + 0.55;
        root.add(sign);
        scene.add(root);
        return { d, root, body, sign, height, hop: 0, yaw: d.yaw };
    });
    return {
        update(s, dt, clock) {
            for (let k = 0; k < items.length; k += 1) {
                const it = items[k]!;
                const st = s.realm.dwellers[k]!;
                const near = Math.hypot(s.x - st.x, s.z - st.z);
                const talking = s.realm.talk === k;
                // Il suit Brin du regard quand il est proche (sinon son regard d'origine, ou sa marche).
                const want = near < 6 && st.stage !== 1 ? Math.atan2(s.x - st.x, s.z - st.z) : st.yaw;
                const d = Math.atan2(Math.sin(want - it.yaw), Math.cos(want - it.yaw));
                it.yaw += d * Math.min(1, dt * 5);
                if (s.events.includes('line') && talking) it.hop = 1;
                if (s.events.includes('talk') && talking) it.hop = 1;
                it.hop = Math.max(0, it.hop - dt * 3);
                const walking = it.d.quest?.kind === 'escort' && st.stage === 1;
                const bob = walking ? Math.abs(Math.sin(clock * 9)) * 0.08 : Math.sin(it.hop * Math.PI) * 0.18;
                it.root.position.set(st.x, st.y + bob, st.z);
                it.root.rotation.y = it.yaw;
                const breathe = 1 + Math.sin(clock * 2.1 + k) * 0.025;
                it.body.scale.set(1 / breathe, breathe, 1 / breathe);
                showSign(it, st.stage, talking, clock);
            }
        },
        dispose() {
            for (const it of items) scene.remove(it.root);
            for (const g of kit.geometries) g.dispose();
            for (const m of Object.values(kit.materials)) m.dispose();
        },
    };
}
