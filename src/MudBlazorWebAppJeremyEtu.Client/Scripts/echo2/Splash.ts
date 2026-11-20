// L'eau réagit à Brin : quand il tombe à l'eau (événement « splash »), une gerbe de gouttes jaillit et retombe, et
// trois anneaux s'élargissent avec un liseré d'écume ; quand il marche dans l'eau peu profonde ou sur un nénuphar,
// de petites rides naissent sous ses pas. Les rides sont dessinées par la surface de l'eau (WaterMaterials.ts) d'après
// une petite liste uniforme ; les gouttes sont des sprites instanciés. Aucune allocation par image.

import * as THREE from 'three/webgpu';
import type { UniformArrayNode } from 'three/webgpu';
import { uniformArray } from 'three/tsl';
import type { Water } from './Room.ts';
import { spriteCloud } from './Sprites.ts';
import type { SimEvent, State } from './Types.ts';
import { RIPPLES } from './WaterMaterials.ts';

const DROPS = 56;
const GRAVITY = 14;
/** Hauteur des pieds sous ou au-dessus de la surface où Brin trouble l'eau (gué, nénuphar qui s'enfonce). */
const WADE_BELOW = 0.5;
const WADE_ABOVE = 0.22;
const MOVING: ReadonlySet<string> = new Set(['ground', 'brake', 'crouch', 'slide', 'poundLand']);
const HIDDEN = -1e4;

export interface Splashes {
    readonly ripples: UniformArrayNode<'vec4'>;
    readonly object: THREE.Object3D;
    update(time: number, state: State, x: number, y: number, z: number, events: readonly SimEvent[]): void;
    dispose(): void;
}

export function createSplashes(waters: readonly Water[], level: number, dot: THREE.Texture): Splashes {
    const slots = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0));
    const ripples = uniformArray(slots, 'vec4' as const);
    let next = 0;
    const drops = spriteCloud(DROPS, { color: '#eef8f6', size: 0.11, map: dot, opacity: 0.9 });
    const velocity = new Float32Array(DROPS * 3);
    drops.positions.fill(HIDDEN);
    drops.touch();
    let flying = 0;
    const last = { x: 0, y: 0, z: 0, time: 0, seen: false };
    let stepClock = 0;

    const ring = (x: number, z: number, start: number, strength: number) => {
        slots[next]!.set(x, z, start, strength);
        next = (next + 1) % RIPPLES;
    };
    const over = (x: number, z: number) => {
        for (const w of waters) if (x > w.x && x < w.x + w.w && z > w.z && z < w.z + w.d) return true;
        return false;
    };

    const burst = (x: number, z: number, time: number) => {
        ring(x, z, time, 1);
        ring(x, z, time + 0.22, 0.6);
        ring(x, z, time + 0.5, 0.35);
        const p = drops.positions;
        for (let i = 0; i < DROPS; i += 1) {
            const a = Math.random() * Math.PI * 2;
            const out = 0.6 + Math.random() * 2.2;
            p[i * 3] = x + Math.cos(a) * 0.25;
            p[i * 3 + 1] = level + 0.05;
            p[i * 3 + 2] = z + Math.sin(a) * 0.25;
            velocity[i * 3] = Math.cos(a) * out;
            velocity[i * 3 + 1] = 2.6 + Math.random() * 4.2;
            velocity[i * 3 + 2] = Math.sin(a) * out;
        }
        flying = DROPS;
    };

    const fly = (dt: number) => {
        if (flying === 0) return;
        const p = drops.positions;
        flying = 0;
        for (let i = 0; i < DROPS; i += 1) {
            if (p[i * 3 + 1]! <= HIDDEN + 1) continue;
            const vy = velocity[i * 3 + 1]! - GRAVITY * dt;
            velocity[i * 3 + 1] = vy;
            p[i * 3] = p[i * 3]! + velocity[i * 3]! * dt;
            const y = p[i * 3 + 1]! + vy * dt;
            p[i * 3 + 1] = y < level ? HIDDEN : y;
            p[i * 3 + 2] = p[i * 3 + 2]! + velocity[i * 3 + 2]! * dt;
            if (y >= level) flying += 1;
        }
        drops.touch();
    };

    /** Pas dans l'eau peu profonde ou sur un nénuphar : une petite ride à chaque pas, une plus douce à l'arrêt. */
    const wade = (time: number, dt: number, state: State, x: number, y: number, z: number, landed: boolean) => {
        const wet = MOVING.has(state.mode) && y < level + WADE_ABOVE && y > level - WADE_BELOW && over(x, z);
        if (!wet) return;
        const speed = Math.hypot(state.vx, state.vz);
        stepClock -= dt;
        if (landed) ring(x, z, time, 0.55);
        else if (stepClock <= 0) ring(x, z, time, speed > 0.5 ? 0.22 : 0.1);
        else return;
        stepClock = speed > 0.5 ? Math.max(0.16, 0.9 / speed) : 1.3;
    };

    return {
        ripples,
        object: drops.object,
        update(time, state, x, y, z, events) {
            const dt = last.seen ? Math.min(0.1, Math.max(0, time - last.time)) : 0;
            // Le jeu ramène Brin au jalon dans le pas même où il tombe à l'eau : la gerbe part de sa dernière position.
            if (events.includes('splash') && last.seen) burst(last.x, last.z, time);
            wade(time, dt, state, x, y, z, events.includes('land'));
            fly(dt);
            last.x = x;
            last.y = y;
            last.z = z;
            last.time = time;
            last.seen = true;
        },
        dispose() {
            drops.dispose();
            last.seen = false;
        },
    };
}
