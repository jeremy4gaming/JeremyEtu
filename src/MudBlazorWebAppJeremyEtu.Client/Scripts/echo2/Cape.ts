// La cape de Brin en mouvement secondaire : dans le modèle, c'est une plaque rigide accrochée à la poitrine.
// Ici elle pend sous la pesanteur (même quand le torse se penche ou fait un salto), traîne derrière Brin selon sa
// vitesse, se soulève en chute et en plané, balance dans les virages, ondule à grande vitesse, et ne rentre jamais
// dans le dos. Deux angles (en arrière, sur le côté) suivent leur cible par un ressort amorti ; la plaque est ensuite
// courbée du haut vers le bas, sommet par sommet.

import * as THREE from 'three/webgpu';
import type { State } from './Types.ts';

const STIFFNESS = 55; // ressort (1/s²)
const DAMPING = 7; // amortissement (1/s) : légèrement sous-amorti, la cape rebondit un peu
const MIN_BACK = 0.06; // rad : la cape ne passe jamais devant ce point (le dos, les jambes)
const MAX_BACK = 1.2;
const MAX_SIDE = 0.7;

/** Ressort amorti d'un angle vers sa cible (Euler semi-implicite, pas fractionné pour rester stable). */
export function spring(angle: number, speed: number, target: number, dt: number): [number, number] {
    let a = angle;
    let v = speed;
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i += 1) {
        v += (STIFFNESS * (target - a) - DAMPING * v) * h;
        a += v * h;
    }
    return [a, v];
}

/** Cible de la cape (rad) d'après le mouvement de Brin dans son propre repère, hors pesanteur. */
export function capeTarget(state: State, turnRate: number, time: number): { back: number; side: number } {
    const forward = state.vx * Math.sin(state.yaw) + state.vz * Math.cos(state.yaw);
    const lateral = state.vx * Math.cos(state.yaw) - state.vz * Math.sin(state.yaw);
    const speed = Math.hypot(state.vx, state.vz);
    // En arrière : l'élan vers l'avant et l'air de la chute la soulèvent ; la montée la plaque.
    let back = 0.065 * Math.max(0, forward) + (state.vy < 0 ? 0.07 * -state.vy : -0.03 * state.vy);
    if (state.mode === 'glide') back += 0.15;
    // Ondulation à grande vitesse ou en plané.
    const wind = Math.min(1, speed / 9 + (state.mode === 'glide' ? 0.5 : 0));
    back += wind * 0.08 * Math.sin(time * 11);
    // Sur le côté : elle part à l'opposé du virage et de la dérive.
    const side = -0.22 * turnRate - 0.05 * lateral;
    return { back, side };
}

export interface Cape {
    update(state: State, dt: number): void;
}

export function createCape(mesh: THREE.Mesh): Cape {
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const rest = Float32Array.from(position.array as Float32Array);
    let length = 0;
    for (let i = 1; i < rest.length; i += 3) length = Math.max(length, -rest[i]!);
    length = Math.max(1e-3, length);
    let back = MIN_BACK;
    let backSpeed = 0;
    let side = 0;
    let sideSpeed = 0;
    let lastYaw: number | null = null;
    let time = 0;
    const down = new THREE.Vector3();
    const chest = new THREE.Quaternion();

    /** Angles qui font pendre la cape à la verticale, dans le repère de la poitrine. */
    const hanging = () => {
        (mesh.parent ?? mesh).getWorldQuaternion(chest);
        down.set(0, -1, 0).applyQuaternion(chest.invert());
        return { back: Math.atan2(-down.z, -down.y), side: Math.atan2(down.x, -down.y) };
    };

    const bend = () => {
        const array = position.array as Float32Array;
        for (let i = 0; i < array.length; i += 3) {
            const x = rest[i]!;
            const y = rest[i + 1]!;
            const z = rest[i + 2]!;
            const t = Math.min(1, Math.max(0, -y / length));
            // Le haut suit la poitrine, le bas suit le plus l'angle : la cape se courbe.
            const a = back * (0.45 + 0.55 * t);
            const s = side * (0.3 + 0.7 * t);
            const y1 = y * Math.cos(a) - z * Math.sin(a);
            const z1 = y * Math.sin(a) + z * Math.cos(a);
            array[i] = x * Math.cos(s) - y1 * Math.sin(s);
            array[i + 1] = x * Math.sin(s) + y1 * Math.cos(s);
            array[i + 2] = z1;
        }
        position.needsUpdate = true;
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
    };

    return {
        update(state, dt) {
            if (dt <= 0) return;
            time += dt;
            let turn = 0;
            if (lastYaw !== null) {
                let d = state.yaw - lastYaw;
                d = Math.atan2(Math.sin(d), Math.cos(d));
                turn = d / dt;
            }
            lastYaw = state.yaw;
            const g = hanging();
            const motion = capeTarget(state, turn, time);
            const backTarget = Math.min(MAX_BACK, Math.max(MIN_BACK, g.back + motion.back));
            const sideTarget = Math.max(-MAX_SIDE, Math.min(MAX_SIDE, g.side + motion.side));
            [back, backSpeed] = spring(back, backSpeed, backTarget, dt);
            [side, sideSpeed] = spring(side, sideSpeed, sideTarget, dt);
            // Butée : la cape rebondit sur le dos au lieu de le traverser.
            if (back < MIN_BACK) {
                back = MIN_BACK;
                backSpeed = Math.abs(backSpeed) * 0.3;
            }
            bend();
        },
    };
}
