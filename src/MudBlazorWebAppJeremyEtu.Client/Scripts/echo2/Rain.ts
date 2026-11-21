// Pluie sur le GPU qui respecte le décor : des milliers de gouttes simulées par un calcul `compute()` (tampons
// `instancedArray`), dans un volume qui suit la caméra (les gouttes qui en sortent reviennent de l'autre côté). Chaque
// goutte lit la carte de hauteur (RainMap.ts) sous elle : sous une branche, un champignon, Brin ou sur le sol, elle
// s'arrête, laisse une éclaboussure au point d'impact et repart d'en haut. Traits de pluie : quadrilatères étirés
// dans le sens de la chute et tournés vers la caméra (flou de mouvement), plus larges et plus pâles au loin (pas de
// scintillement de lignes trop fines). Éclaboussures : couronne de gouttelettes qui jaillissent et retombent.
// Technique d'Anderson Mancini (threejs-conference, `createCollisionRain.js`, MIT © 2026 Anderson Mancini et Sunag),
// réécrite : pas de temps réel (et non par image), éclaboussure au vrai point d'impact de chaque goutte, réapparition
// au-dessus de l'obstacle, traits et éclaboussures dessinés en TSL (aucune texture), densité selon la pluie.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    abs,
    cameraPosition,
    cross,
    float,
    Fn,
    fract,
    hash,
    If,
    instancedArray,
    instanceIndex,
    length,
    max,
    min,
    normalize,
    positionGeometry,
    pow,
    saturate,
    select,
    smoothstep,
    uniform,
    uv,
    vec2,
    vec3,
    vec4,
} from 'three/tsl';
import { RAIN } from './Layers.ts';
import type { Quality } from './Materials.ts';
import { rainHeightAt, rainMapUv } from './Wetness.ts';

/** Gouttes simulées au plus, et dessinées par préréglage (à pleine pluie). */
const MAX_DROPS = 14000;
export const RAIN_DROPS: Record<Quality, number> = { low: 2500, medium: 5000, high: 9000, ultra: 14000 };
/** Côté du volume de pluie (cases), centré un peu devant la caméra. */
const AREA = 40;
/** Durée de vie d'une éclaboussure (secondes). */
const SPLASH_LIFE = 0.3;

export interface Rain {
    /** Tampons des gouttes (mise au point : `renderer.getArrayBufferAsync(buffers.position.value)`). */
    readonly buffers: { position: { value: unknown }; splash: { value: unknown } };
    setQuality(quality: Quality): void;
    /**
     * Fait avancer les gouttes. `x, y, z` : centre du volume (devant la caméra) ; `amount` : intensité de la pluie
     * (0 à 1) ; `light` : couleur de la lumière du ciel (les traits la renvoient).
     */
    update(dt: number, time: number, x: number, y: number, z: number, amount: number, light: THREE.Color): void;
    dispose(): void;
}

/** Quadrilatère unitaire (x de -0,5 à 0,5, y de 0 à 1) avec ses coordonnées de texture. */
function quad(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    return g;
}

export function createRain(scene: THREE.Scene, renderer: THREE.WebGPURenderer): Rain {
    const position = instancedArray(MAX_DROPS, 'vec4');
    const velocity = instancedArray(MAX_DROPS, 'vec4');
    const splash = instancedArray(MAX_DROPS, 'vec4');
    const centre = uniform(new THREE.Vector3());
    const delta = uniform(0);
    const clock = uniform(0);
    const wind = uniform(new THREE.Vector2(1.1, 0.35));
    const tint = uniform(new THREE.Color(0.7, 0.75, 0.8));
    const idx = float(instanceIndex);

    /** Sol (hauteur du plus haut obstacle) sous un point ; très bas s'il n'y a rien. */
    const floorAt = (xz: Node<'vec2'>) => {
        return rainHeightAt(rainMapUv(xz));
    };
    /** Replace une goutte en haut du volume, au-dessus de l'obstacle sous elle. */
    const respawn = (p: Node<'vec4'>, v: Node<'vec4'>, seed: Node<'float'>) => {
        const x = centre.x.add(hash(seed).sub(0.5).mul(AREA));
        const z = centre.z.add(hash(seed.add(1)).sub(0.5).mul(AREA));
        const top = max(centre.y.add(5), floorAt(vec2(x, z)).add(1));
        p.assign(vec4(x, top.add(hash(seed.add(2)).mul(22)), z, 0));
        const fall = hash(seed.add(3)).mul(2.5).add(8.5);
        v.assign(vec4(wind.x, fall.negate(), wind.y, 0));
    };
    const init = Fn(() => {
        const p = position.element(instanceIndex) as unknown as Node<'vec4'>;
        const v = velocity.element(instanceIndex) as unknown as Node<'vec4'>;
        respawn(p, v, idx.mul(7.31));
        p.y.subAssign(hash(idx.mul(3.7)).mul(28));
        splash.element(instanceIndex).assign(vec4(0, -1e4, 0, -100));
    })().compute(MAX_DROPS);
    const step = Fn(() => {
        const p = position.element(instanceIndex) as unknown as Node<'vec4'>;
        const v = velocity.element(instanceIndex) as unknown as Node<'vec4'>;
        const next = p.xyz.add(v.xyz.mul(delta)).toVar();
        // Volume torique autour du centre : ce qui sort d'un côté rentre de l'autre.
        const half = AREA / 2;
        next.x.assign(centre.x.add(fract(next.x.sub(centre.x).add(half).div(AREA)).mul(AREA).sub(half)));
        next.z.assign(centre.z.add(fract(next.z.sub(centre.z).add(half).div(AREA)).mul(AREA).sub(half)));
        const ground = floorAt(next.xz);
        const seed = idx.add(fract(clock.mul(0.618)).mul(9973)).add(clock.mul(31));
        If(next.y.lessThan(ground), () => {
            // Impact : éclaboussure au point touché, puis la goutte repart d'en haut.
            splash.element(instanceIndex).assign(vec4(next.x, ground.add(0.02), next.z, clock));
            respawn(p, v, seed);
        })
            .ElseIf(next.y.lessThan(centre.y.sub(30)), () => {
                respawn(p, v, seed);
            })
            .Else(() => {
                p.assign(vec4(next, 0));
            });
    })().compute(MAX_DROPS);

    // Traits : étirés le long de la vitesse (la tête en bas), tournés vers la caméra.
    const drop = position.toAttribute() as unknown as Node<'vec4'>;
    const speed = velocity.toAttribute() as unknown as Node<'vec4'>;
    const dir = normalize(speed.xyz);
    const toEye = cameraPosition.sub(drop.xyz);
    const dist = length(toEye);
    const side = normalize(cross(dir, toEye));
    const width = max(float(0.012), dist.mul(0.0024));
    const streakLength = length(speed.xyz).mul(0.032);
    const streakMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    streakMat.positionNode = drop.xyz
        .add(side.mul(positionGeometry.x.mul(width)))
        .sub(dir.mul(positionGeometry.y.mul(streakLength)));
    const u = uv();
    const across = pow(saturate(float(1).sub(abs(u.x.mul(2).sub(1)))), 1.5);
    const along = smoothstep(0, 0.25, u.y).mul(smoothstep(1, 0.55, u.y));
    const thin = min(float(1), float(0.03).div(width));
    const range = smoothstep(0.6, 2.5, dist).mul(smoothstep(AREA * 0.75, AREA * 0.4, dist));
    streakMat.colorNode = tint;
    streakMat.opacityNode = across.mul(along).mul(thin).mul(range).mul(0.55);
    const streaks = new THREE.Mesh(quad(), streakMat);
    streaks.frustumCulled = false;
    streaks.renderOrder = 12;

    // Éclaboussures : une couronne de gouttelettes qui jaillissent puis retombent, tournée vers la caméra.
    const hit = splash.toAttribute() as unknown as Node<'vec4'>;
    const age = clock.sub(hit.w);
    const k = saturate(age.div(SPLASH_LIFE));
    const alive = select(age.lessThan(SPLASH_LIFE), float(1), float(0));
    const size = float(0.22)
        .mul(k.mul(0.7).add(0.3))
        .mul(alive)
        .mul(hash(idx.add(5)).mul(0.6).add(0.6));
    const right = normalize(cross(vec3(0, 1, 0), cameraPosition.sub(hit.xyz)));
    const splashMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    splashMat.positionNode = hit.xyz
        .add(right.mul(positionGeometry.x.mul(size).mul(2)))
        .add(vec3(0, positionGeometry.y.mul(size), 0));
    const sp = vec2(u.x.mul(2).sub(1), u.y);
    const kf = saturate(clock.sub(hit.w).div(SPLASH_LIFE));
    // Couronne : sept gouttelettes sur un cercle qui s'élargit (vu de biais : une ellipse), projetées en l'air puis
    // retombées ; un anneau d'eau au pied, au début de l'impact.
    const radius = kf.mul(0.7).add(0.12);
    let crown: Node<'float'> = float(0);
    for (let j = 0; j < 7; j += 1) {
        const a = (j / 7) * Math.PI * 2 + 0.4;
        const lift = 0.55 + ((j * 3) % 7) * 0.06;
        const at = vec2(
            radius.mul(Math.cos(a)),
            radius
                .mul(Math.sin(a) * 0.22)
                .add(kf.mul(float(1).sub(kf)).mul(lift * 3.4))
                .add(0.1)
        );
        const d = length(sp.sub(at).mul(vec2(1, 1.5)));
        crown = crown.add(smoothstep(0.11, 0.035, d));
    }
    const ellipse = length(vec2(sp.x, u.y.sub(0.08).mul(4.5)));
    const sheet = smoothstep(0.09, 0, abs(ellipse.sub(radius)))
        .mul(smoothstep(0.6, 0, kf))
        .mul(0.45);
    splashMat.colorNode = tint;
    splashMat.opacityNode = saturate(crown.add(sheet)).mul(float(1).sub(kf)).mul(0.75);
    const splashes = new THREE.Mesh(quad(), splashMat);
    splashes.frustumCulled = false;
    splashes.renderOrder = 11;

    // Calque de la pluie seul (Layers.ts) : la caméra du jeu le voit, la pré-passe de l'occlusion ambiante non.
    const group = new THREE.Group();
    group.name = 'Pluie';
    for (const mesh of [streaks, splashes]) {
        mesh.layers.set(RAIN);
        mesh.userData['rainMap'] = false;
        group.add(mesh);
    }
    group.userData['rainMap'] = false;
    group.visible = false;
    scene.add(group);

    let drops = RAIN_DROPS.high;
    let started = false;
    return {
        buffers: { position, splash },
        setQuality(quality) {
            drops = RAIN_DROPS[quality];
        },
        update(dt, time, x, y, z, amount, light) {
            const active = amount > 0.01;
            group.visible = active;
            if (!active) return;
            centre.value.set(x, y, z);
            delta.value = Math.min(dt, 0.05);
            clock.value = time;
            tint.value.copy(light);
            if (!started) {
                void renderer.compute(init);
                started = true;
            }
            void renderer.compute(step);
            const n = Math.round(drops * Math.min(1, amount));
            streaks.count = n;
            splashes.count = n;
        },
        dispose() {
            scene.remove(group);
            for (const mesh of [streaks, splashes]) {
                mesh.geometry.dispose();
                (mesh.material as THREE.Material).dispose();
            }
            init.dispose();
            step.dispose();
            position.dispose();
            velocity.dispose();
            splash.dispose();
        },
    };
}
