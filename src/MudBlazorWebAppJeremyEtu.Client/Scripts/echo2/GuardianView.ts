// Rendu du gardien (le Grondebois) : une souche massive aux cornes de bélier en racines, mousse sur le dos (qui luit
// quand il est assommé : là qu'il faut sauter), yeux d'ambre qui s'embrasent quand il se cabre, quatre pattes-racines
// qui battent pendant la charge, poussière derrière lui ; onde de choc en anneau de lumière ; vaincu, il s'enfonce
// dans le sol. Les phases se lisent d'un coup d'œil (Guardian.ts).

import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { eyeMaterial, mossMaterial, plainMaterial, trunkMaterial } from './CreatureLook.ts';
import { GUARDIAN_HEIGHT, GUARDIAN_RADIUS, PHASE } from './Guardian.ts';
import type { GuardianState } from './MechanicTypes.ts';
import { lightMaterial } from './RealmLook.ts';
import type { Part } from './RealmParts.ts';
import type { Room } from './Room.ts';
import { spriteCloud } from './Sprites.ts';

const shadowed = (m: THREE.Mesh) => {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
};

interface Body {
    root: THREE.Group;
    body: THREE.Group;
    legs: THREE.Mesh[];
    wave: THREE.Mesh;
    dust: number;
}

/** Le corps d'un gardien, matières partagées. */
function build(
    scene: THREE.Scene,
    m: Record<string, THREE.Material>,
    waveMat: THREE.Material,
    geos: THREE.BufferGeometry[]
): Body {
    const add = (g: THREE.BufferGeometry, mat: string) => {
        geos.push(g);
        return shadowed(new THREE.Mesh(g, m[mat]));
    };
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const trunk = add(
        new THREE.CylinderGeometry(GUARDIAN_RADIUS * 0.85, GUARDIAN_RADIUS, GUARDIAN_HEIGHT * 0.8, 28, 4),
        'trunk'
    );
    trunk.position.y = GUARDIAN_HEIGHT * 0.5;
    const back = add(new THREE.SphereGeometry(GUARDIAN_RADIUS * 0.88, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), 'moss');
    back.position.y = GUARDIAN_HEIGHT * 0.88;
    back.scale.set(1, 0.42, 1);
    body.add(trunk, back);
    for (const side of [-1, 1]) {
        // Corne de bélier en racine : une spirale qui part du front, s'enroule vers l'arrière puis revient en avant.
        const points: THREE.Vector3[] = [];
        for (let i = 0; i <= 24; i += 1) {
            const t = i / 24;
            const a = t * Math.PI * 1.6;
            const r = 0.55 * (1 - t * 0.45);
            points.push(new THREE.Vector3(side * (0.25 + t * 0.35), Math.sin(a) * r, -Math.cos(a) * r + 0.55));
        }
        const horn = add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 0.16, 12), 'horn');
        horn.geometry.computeVertexNormals();
        horn.position.set(side * 0.85, GUARDIAN_HEIGHT * 0.82, 0.55);
        const eye = add(new THREE.SphereGeometry(0.17, 18, 14), 'eye');
        eye.position.set(side * 0.5, GUARDIAN_HEIGHT * 0.62, GUARDIAN_RADIUS * 0.86);
        body.add(horn, eye);
    }
    const legs: THREE.Mesh[] = [];
    for (const [x, z] of [
        [-0.9, 0.8],
        [0.9, 0.8],
        [-0.9, -0.8],
        [0.9, -0.8],
    ] as const) {
        const leg = add(new THREE.CylinderGeometry(0.28, 0.38, 0.7, 10), 'trunk');
        leg.position.set(x, 0.3, z);
        legs.push(leg);
        body.add(leg);
    }
    const ringGeo = new THREE.TorusGeometry(1, 0.12, 8, 96);
    ringGeo.rotateX(Math.PI / 2);
    geos.push(ringGeo);
    const wave = new THREE.Mesh(ringGeo, waveMat);
    wave.visible = false;
    scene.add(root, wave);
    return { root, body, legs, wave, dust: 0 };
}

/** Pose du corps selon la phase : endormi enfoncé, cabré avant la charge, titubant assommé, enfoui une fois vaincu. */
function pose(b: Body, st: GuardianState, clock: number): void {
    const t = st.time;
    let pitch = 0;
    let sink = 0;
    let roll = 0;
    if (st.phase === 'sleep') sink = 0.35;
    else if (st.phase === 'windup') pitch = -0.35 * Math.min(1, t / 0.3) + Math.sin(clock * 40) * 0.02;
    else if (st.phase === 'charge') pitch = 0.18;
    else if (st.phase === 'stunned') roll = Math.sin(clock * 3.2) * 0.12;
    else if (st.phase === 'hurt') roll = Math.sin(clock * 30) * 0.08 * (1 - t / PHASE.hurt);
    else if (st.phase === 'slam') pitch = t < PHASE.slam * 0.7 ? -0.5 * (t / (PHASE.slam * 0.7)) : 0.1;
    else if (st.phase === 'down') sink = Math.min(1, t / 1.6) * (GUARDIAN_HEIGHT + 0.6);
    b.body.rotation.set(pitch, 0, roll);
    b.body.position.y = -sink;
    const stride = st.phase === 'charge' ? clock * 18 : st.phase === 'stalk' ? clock * 6 : 0;
    for (let i = 0; i < b.legs.length; i += 1)
        b.legs[i]!.position.y = 0.3 + Math.max(0, Math.sin(stride + i * Math.PI * 0.5)) * 0.25;
}

/** Gardiens : corps, onde de choc, poussière de charge. */
export function createGuardians(scene: THREE.Scene, room: Room): Part {
    const list = room.guardians ?? [];
    const geos: THREE.BufferGeometry[] = [];
    const glow = uniform(0);
    const eyesGlow = uniform(0.4);
    const mats: Record<string, THREE.Material> = {
        trunk: trunkMaterial(),
        moss: mossMaterial('#2c4f1d', '#7fae46', glow),
        horn: plainMaterial('#3a2a1c', 0.7),
        eye: eyeMaterial('#ffb02e', 3, eyesGlow),
    };
    const waveMat = lightMaterial('#ffb36a', 0.9);
    const bodies = list.map(() => build(scene, mats, waveMat, geos));
    const dust = spriteCloud(64, { color: '#a89878', size: 0.9, opacity: 0.5 });
    scene.add(dust.object);
    let dustHead = 0;
    return {
        update(s, dt, clock) {
            let stunned = 0;
            let fierce = 0.4;
            for (let k = 0; k < bodies.length; k += 1) {
                const b = bodies[k]!;
                const g = list[k]!;
                const st = s.realm.guardians[k]!;
                b.root.position.set(st.x, g.y, st.z);
                b.root.rotation.y = st.yaw;
                pose(b, st, clock);
                if (st.phase === 'stunned') stunned = 1;
                if (st.phase === 'windup' || st.phase === 'charge') fierce = 2.2;
                if (st.phase === 'sleep' || st.phase === 'down') fierce = 0.05;
                b.wave.visible = st.wave > 0;
                if (st.wave > 0) {
                    b.wave.position.set(st.x, g.y + 0.15, st.z);
                    b.wave.scale.set(st.wave, 1, st.wave);
                }
                // Poussière derrière la charge.
                b.dust += st.phase === 'charge' ? dt * 40 : 0;
                while (b.dust >= 1) {
                    b.dust -= 1;
                    const i = dustHead % 64;
                    dustHead += 1;
                    dust.positions[i * 3] = st.x - Math.sin(st.yaw) * 1.4 + Math.sin(clock * 13 + i) * 0.6;
                    dust.positions[i * 3 + 1] = g.y + 0.3;
                    dust.positions[i * 3 + 2] = st.z - Math.cos(st.yaw) * 1.4 + Math.cos(clock * 11 + i) * 0.6;
                }
            }
            for (let i = 0; i < 64; i += 1) dust.positions[i * 3 + 1]! += dt * 0.6;
            dust.touch();
            glow.value += (stunned - glow.value) * Math.min(1, dt * 6);
            eyesGlow.value += (fierce - eyesGlow.value) * Math.min(1, dt * 5);
        },
        dispose() {
            for (const b of bodies) scene.remove(b.root, b.wave);
            scene.remove(dust.object);
            for (const g of geos) g.dispose();
            for (const m of Object.values(mats)) m.dispose();
            waveMat.dispose();
            dust.dispose();
        },
    };
}
