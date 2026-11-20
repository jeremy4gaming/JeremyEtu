// Effets de particules qui accompagnent les mouvements de Brin (étape 3) : poussière au saut, à la réception (d'autant
// plus large que la chute est forte), aux pas de course, au freinage et au pivot, anneau après l'attaque plongeante,
// bouffée contre le mur au saut au mur ; étincelles aux ramassages ; filets de vent au bord de la feuille en plané.
// Un seul réservoir de particules, dessiné en un seul appel (points au shader, ronds et doux).
// La logique (`emitFor`, `stepParticles`) ne touche pas au rendu : elle est testée sous Node.

import * as THREE from 'three';
import type { Tuning } from './Tuning.ts';
import { HEIGHT, RADIUS, type SimEvent, type State } from './Types.ts';

export const MAX_PARTICLES = 320;

export type ParticleKind = 'dust' | 'spark' | 'memory' | 'wind';

/** Couleur (r, g, b) et opacité de départ de chaque sorte. */
const LOOK: Record<ParticleKind, [number, number, number, number]> = {
    dust: [0.93, 0.88, 0.76, 0.75],
    spark: [1, 0.84, 0.4, 1],
    memory: [0.75, 0.92, 1, 1],
    wind: [1, 1, 1, 0.55],
};

/** Réservoir : tableaux plats, une case par particule ; `life` à 0 = libre. */
export interface Particles {
    kind: ParticleKind[];
    pos: Float32Array;
    vel: Float32Array;
    life: Float32Array;
    span: Float32Array;
    size: Float32Array;
    /** Croissance de la taille par seconde (poussière qui s'étale) ou décroissance (étincelle). */
    grow: Float32Array;
    next: number;
    seed: number;
    /** Temps depuis le dernier pas de course (poussière des pieds). */
    stride: number;
    foot: number;
    /** Part des particules réellement émises (qualité d'affichage) : 1 = toutes, 0 = aucune. */
    density: number;
}

export function createParticles(seed = 1): Particles {
    return {
        kind: Array.from({ length: MAX_PARTICLES }, () => 'dust' as ParticleKind),
        pos: new Float32Array(MAX_PARTICLES * 3),
        vel: new Float32Array(MAX_PARTICLES * 3),
        life: new Float32Array(MAX_PARTICLES),
        span: new Float32Array(MAX_PARTICLES),
        size: new Float32Array(MAX_PARTICLES),
        grow: new Float32Array(MAX_PARTICLES),
        next: 0,
        seed,
        stride: 0,
        foot: 1,
        density: 1,
    };
}

/** Nombre pseudo-aléatoire déterministe dans [0, 1[ (les tests rejouent les mêmes effets). */
function random(p: Particles): number {
    p.seed = (p.seed * 1664525 + 1013904223) >>> 0;
    return p.seed / 4294967296;
}

interface Spawn {
    kind: ParticleKind;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    size: number;
    grow: number;
}

function spawn(p: Particles, s: Spawn): void {
    if (p.density < 1 && random(p) >= p.density) return;
    const i = p.next;
    p.next = (p.next + 1) % MAX_PARTICLES; // le réservoir plein recycle la plus ancienne
    p.kind[i] = s.kind;
    p.pos.set([s.x, s.y, s.z], i * 3);
    p.vel.set([s.vx, s.vy, s.vz], i * 3);
    p.life[i] = s.life;
    p.span[i] = s.life;
    p.size[i] = s.size;
    p.grow[i] = s.grow;
}

/** Un anneau de poussière au sol, `count` bouffées qui partent vers l'extérieur à `speed`. */
function ring(p: Particles, x: number, y: number, z: number, count: number, speed: number, size: number): void {
    for (let k = 0; k < count; k += 1) {
        const a = (k / count) * Math.PI * 2 + random(p) * 0.5;
        const v = speed * (0.75 + random(p) * 0.5);
        spawn(p, {
            kind: 'dust',
            x: x + Math.sin(a) * RADIUS * 0.8,
            y: y + 0.05,
            z: z + Math.cos(a) * RADIUS * 0.8,
            vx: Math.sin(a) * v,
            vy: 0.4 + random(p) * 0.5,
            vz: Math.cos(a) * v,
            life: 0.45 + random(p) * 0.2,
            size: size * (0.8 + random(p) * 0.4),
            grow: size * 1.4,
        });
    }
}

/** Une bouffée vers une direction (dx, dz) : freinage, pivot, saut au mur, pas de course. */
function puff(
    p: Particles,
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    count: number,
    size: number
): void {
    for (let k = 0; k < count; k += 1) {
        const spread = (random(p) - 0.5) * 1.2;
        const v = 1.2 + random(p) * 1.2;
        spawn(p, {
            kind: 'dust',
            x: x + (random(p) - 0.5) * 0.2,
            y: y + 0.08 + random(p) * 0.1,
            z: z + (random(p) - 0.5) * 0.2,
            vx: (dx + dz * spread) * v,
            vy: 0.6 + random(p) * 0.6,
            vz: (dz - dx * spread) * v,
            life: 0.35 + random(p) * 0.2,
            size: size * (0.8 + random(p) * 0.4),
            grow: size * 1.2,
        });
    }
}

/** Étincelles qui jaillissent d'un objet ramassé. */
function sparkle(p: Particles, kind: 'spark' | 'memory', x: number, y: number, z: number, count: number): void {
    for (let k = 0; k < count; k += 1) {
        const a = random(p) * Math.PI * 2;
        const up = random(p);
        const v = 2 + random(p) * 2;
        spawn(p, {
            kind,
            x,
            y,
            z,
            vx: Math.sin(a) * v * (1 - up * 0.5),
            vy: 1.5 + up * 3,
            vz: Math.cos(a) * v * (1 - up * 0.5),
            life: 0.4 + random(p) * 0.3,
            size: kind === 'memory' ? 0.22 : 0.15,
            grow: -0.2,
        });
    }
}

/** Où et comment émettre : les pieds de Brin à l'écran, son regard (fx, fz). */
interface At {
    x: number;
    y: number;
    z: number;
    fx: number;
    fz: number;
}

/** Les effets ponctuels, un par événement de la simulation. */
const BURSTS: Partial<Record<SimEvent, (p: Particles, a: At, s: State) => void>> = {
    jump: (p, a) => ring(p, a.x, a.y, a.z, 6, 1.4, 0.22),
    land: (p, a, s) => {
        if (s.landSpeed >= -5) return;
        const hard = Math.min(1, -s.landSpeed / 22);
        ring(p, a.x, a.y, a.z, Math.round(6 + hard * 8), 1.2 + hard * 2.2, 0.22 + hard * 0.14);
    },
    poundLand: (p, a) => ring(p, a.x, a.y, a.z, 18, 4, 0.36),
    skid: (p, a) => puff(p, a.x + a.fx * 0.3, a.y, a.z + a.fz * 0.3, a.fx, a.fz, 5, 0.22),
    pivot: (p, a) => puff(p, a.x + a.fx * 0.3, a.y, a.z + a.fz * 0.3, a.fx, a.fz, 5, 0.22),
    wallJump: (p, a) => puff(p, a.x - a.fx * RADIUS, a.y + HEIGHT * 0.4, a.z - a.fz * RADIUS, -a.fx, -a.fz, 6, 0.2),
    shard: (p, a) => sparkle(p, 'spark', a.x, a.y + HEIGHT * 0.5, a.z, 8),
    memory: (p, a) => sparkle(p, 'memory', a.x, a.y + HEIGHT * 0.6, a.z, 22),
};

/** Pas de course : une petite bouffée derrière chaque pied, au rythme de la foulée (plus serré en glissade). */
function footsteps(p: Particles, s: State, a: At, t: Tuning, dt: number): void {
    p.stride += dt;
    const running = (s.mode === 'ground' && Math.hypot(s.vx, s.vz) > t.runSpeed * 0.6) || s.mode === 'slide';
    if (!running || p.stride < (s.mode === 'slide' ? 0.06 : 0.17)) return;
    p.stride = 0;
    p.foot = -p.foot;
    const side = s.mode === 'slide' ? 0 : p.foot * 0.14;
    puff(p, a.x - a.fx * 0.15 + a.fz * side, a.y, a.z - a.fz * 0.15 - a.fx * side, -a.fx * 0.4, -a.fz * 0.4, 1, 0.16);
}

/** Plané : des filets de vent quittent les deux bords de la feuille et filent vers l'arrière. */
function wind(p: Particles, s: State, a: At, dt: number): void {
    if (s.mode !== 'glide' || random(p) >= dt * 36) return;
    const side = random(p) < 0.5 ? -1 : 1;
    spawn(p, {
        kind: 'wind',
        x: a.x + a.fz * side * 0.55,
        y: a.y + HEIGHT * 1.05,
        z: a.z - a.fx * side * 0.55,
        vx: -s.vx * 0.6 - a.fx * 0.8,
        vy: 1.2,
        vz: -s.vz * 0.6 - a.fz * 0.8,
        life: 0.45,
        size: 0.12,
        grow: -0.12,
    });
}

/**
 * Émet les effets de cette image : ceux des événements de la simulation, et les effets continus (pas de course,
 * freinage, vent du plané). `x, y, z` : les pieds de Brin à l'écran.
 */
export function emitFor(
    p: Particles,
    s: State,
    x: number,
    y: number,
    z: number,
    events: readonly SimEvent[],
    t: Tuning,
    dt: number
): void {
    const a: At = { x, y, z, fx: Math.sin(s.yaw), fz: Math.cos(s.yaw) };
    for (const e of events) BURSTS[e]?.(p, a, s);
    footsteps(p, s, a, t, dt);
    // Freinage : de la poussière sous les pieds tant qu'il dure.
    if (s.mode === 'brake' && Math.hypot(s.vx, s.vz) > 1 && random(p) < dt * 30)
        puff(p, x + a.fx * 0.2, y, z + a.fz * 0.2, a.fx, a.fz, 1, 0.2);
    wind(p, s, a, dt);
}

/** Fait vivre les particules : vitesse freinée par l'air, un peu de pesanteur pour les étincelles, âge. */
export function stepParticles(p: Particles, dt: number): number {
    let alive = 0;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
        if (p.life[i]! <= 0) continue;
        p.life[i] = Math.max(0, p.life[i]! - dt);
        if (p.life[i]! <= 0) continue;
        alive += 1;
        const drag = Math.exp(-dt * (p.kind[i] === 'dust' ? 4 : 2));
        const fall = p.kind[i] === 'spark' || p.kind[i] === 'memory' ? 9 : p.kind[i] === 'dust' ? 0.6 : 0;
        const j = i * 3;
        p.vel[j] = p.vel[j]! * drag;
        p.vel[j + 1] = p.vel[j + 1]! * drag - fall * dt;
        p.vel[j + 2] = p.vel[j + 2]! * drag;
        p.pos[j] = p.pos[j]! + p.vel[j]! * dt;
        p.pos[j + 1] = p.pos[j + 1]! + p.vel[j + 1]! * dt;
        p.pos[j + 2] = p.pos[j + 2]! + p.vel[j + 2]! * dt;
        p.size[i] = Math.max(0.01, p.size[i]! + p.grow[i]! * dt);
    }
    return alive;
}

export interface Effects {
    update(state: State, x: number, y: number, z: number, events: readonly SimEvent[], t: Tuning, dt: number): void;
    /** Taille de l'écran (pixels du tampon de dessin) et angle de vue, pour la taille des points. */
    resize(heightPixels: number, fovDegrees: number): void;
    /** Part des particules émises (0 : effets coupés). */
    setDensity(density: number): void;
    dispose(): void;
}

export function createEffects(scene: THREE.Scene): Effects {
    const particles = createParticles(Date.now() >>> 0);
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
    const size = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES), 1);
    const tint = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 4), 4);
    for (const a of [position, size, tint]) a.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setAttribute('size', size);
    geometry.setAttribute('tint', tint);
    const material = new THREE.ShaderMaterial({
        uniforms: { scale: { value: 400 } },
        vertexShader: `
            attribute float size;
            attribute vec4 tint;
            uniform float scale;
            varying vec4 vTint;
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                // Tout près de l'objectif (poussière laissée derrière Brin, que la caméra rattrape), la particule
                // s'efface au lieu de devenir une énorme tache floue ; sa taille à l'écran reste bornée.
                vTint = vec4(tint.rgb, tint.a * smoothstep(1.2, 3.0, -mv.z));
                gl_PointSize = vTint.a > 0.0 ? min(size * scale / -mv.z, 64.0) : 0.0;
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: `
            varying vec4 vTint;
            void main() {
                float d = length(gl_PointCoord - 0.5);
                float a = vTint.a * smoothstep(0.5, 0.15, d);
                if (a < 0.01) discard;
                gl_FragColor = vec4(vTint.rgb, a);
            }`,
        transparent: true,
        depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 2;
    scene.add(points);

    return {
        update(state, x, y, z, events, t, dt) {
            if (!points.visible) return;
            emitFor(particles, state, x, y, z, events, t, dt);
            stepParticles(particles, dt);
            for (let i = 0; i < MAX_PARTICLES; i += 1) {
                const life = particles.life[i]!;
                const look = LOOK[particles.kind[i]!];
                // Apparition rapide, puis effacement sur la fin de vie.
                const age = 1 - life / Math.max(1e-3, particles.span[i]!);
                const alpha = life > 0 ? look[3] * Math.min(1, age * 8) * Math.min(1, (1 - age) * 2.2) : 0;
                position.setXYZ(i, particles.pos[i * 3]!, particles.pos[i * 3 + 1]!, particles.pos[i * 3 + 2]!);
                size.setX(i, particles.size[i]!);
                tint.setXYZW(i, look[0], look[1], look[2], alpha);
            }
            position.needsUpdate = size.needsUpdate = tint.needsUpdate = true;
        },
        setDensity(density) {
            particles.density = density;
            points.visible = density > 0;
            if (density <= 0) particles.life.fill(0);
        },
        resize(heightPixels, fovDegrees) {
            material.uniforms['scale']!.value = heightPixels / (2 * Math.tan((fovDegrees * Math.PI) / 360));
        },
        dispose() {
            scene.remove(points);
            geometry.dispose();
            material.dispose();
        },
    };
}
