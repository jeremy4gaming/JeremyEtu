// La vie du Bois des Sources, entièrement animée sur le GPU (TSL : seule l'horloge change à chaque image) :
// papillons qui volettent au-dessus des prairies, libellules qui filent au ras de l'eau, oiseaux qui tournent au loin,
// feuilles qui tombent des couronnes en tournoyant. Un maillage instancié par espèce (un appel de dessin chacune).

import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
    abs,
    atan,
    cos,
    float,
    fract,
    instancedBufferAttribute,
    positionGeometry,
    sign,
    sin,
    smoothstep,
    texture,
    transformNormalToView,
    uniform,
    uv,
    vec3,
    vec4,
} from 'three/tsl';
import { bleedTexture } from './Foliage.ts';
import { seeded } from './NatureKit.ts';
import type { Decor } from './Room.ts';

type Ctx = CanvasRenderingContext2D;

/** Ailes (moitié gauche et droite d'une même image), corps au milieu ; ou une feuille seule (`leaf`). */
function wingTexture(kind: 'butterfly' | 'dragonfly' | 'leaf' | 'bird'): THREE.DataTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d') as Ctx;
    const wing = (dir: number) => {
        ctx.save();
        ctx.translate(64, 64);
        ctx.scale(dir, 1);
        if (kind === 'butterfly') {
            ctx.fillStyle = '#f4f0e8';
            ctx.beginPath();
            ctx.ellipse(30, -20, 30, 24, -0.5, 0, Math.PI * 2);
            ctx.ellipse(24, 22, 20, 18, 0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#2a2018';
            ctx.lineWidth = 5;
            ctx.stroke();
            ctx.fillStyle = '#2a2018';
            ctx.beginPath();
            ctx.arc(40, -26, 5, 0, Math.PI * 2);
            ctx.fill();
        } else if (kind === 'dragonfly') {
            ctx.fillStyle = 'rgba(220,240,255,0.75)';
            ctx.beginPath();
            ctx.ellipse(34, -8, 32, 7, -0.15, 0, Math.PI * 2);
            ctx.ellipse(30, 10, 28, 6, 0.2, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.fillStyle = '#26221e';
            ctx.beginPath();
            ctx.moveTo(0, -4);
            ctx.quadraticCurveTo(30, -18, 62, 6);
            ctx.quadraticCurveTo(30, 0, 0, 8);
            ctx.fill();
        }
        ctx.restore();
    };
    if (kind === 'leaf') {
        ctx.fillStyle = '#d8b060';
        ctx.beginPath();
        ctx.moveTo(64, 8);
        ctx.quadraticCurveTo(120, 64, 64, 120);
        ctx.quadraticCurveTo(8, 64, 64, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(110,70,30,0.6)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(64, 10);
        ctx.lineTo(64, 124);
        ctx.stroke();
    } else {
        wing(1);
        wing(-1);
        ctx.fillStyle = kind === 'dragonfly' ? '#2f8fa0' : '#2a2018';
        ctx.fillRect(61, kind === 'dragonfly' ? 10 : 34, 6, kind === 'dragonfly' ? 110 : 60);
    }
    return bleedTexture(c);
}

interface Species {
    texture: THREE.DataTexture;
    /** Envergure (cases). */
    size: number;
    /** Battements (rad/s) et amplitude (rad) ; vitesse et rayon de la ronde. */
    flap: number;
    amp: number;
    speed: number;
    radius: number;
    /** Ronde à plat (oiseaux) ou chute (feuilles). */
    motion: 'flutter' | 'circle' | 'fall';
}

/** Ce qui varie d'un exemplaire à l'autre : sa place, sa graine, sa teinte. */
interface Flock {
    homes: number[];
    seeds: number[];
    tints: number[];
}

/** Le plan d'une aile double (x de -1 à 1, à plat) ou d'une feuille. */
function wingGeometry(size: number): THREE.BufferGeometry {
    const g = new THREE.PlaneGeometry(size, size, 2, 1);
    g.rotateX(-Math.PI / 2);
    return g;
}

/** Position animée (TSL) d'un sommet : battement des ailes, trajectoire, cap. */
function animate(sp: Species, time: UniformNode<'float', number>, home: Node<'vec3'>, seed: Node<'float'>) {
    const p = positionGeometry;
    const t = time.mul(sp.speed).add(seed.mul(37));
    // Les ailes battent autour de l'axe du corps (z) ; une feuille tournoie sur elle-même.
    const flap = sin(time.mul(sp.flap).add(seed.mul(6.28))).mul(sp.amp);
    const ax = abs(p.x);
    const local =
        sp.motion === 'fall'
            ? vec3(p.x.mul(cos(t.mul(3))), p.x.mul(sin(t.mul(3))), p.z)
            : vec3(ax.mul(cos(flap)).mul(sign(p.x)), ax.mul(sin(flap)), p.z);
    let offset: Node<'vec3'>;
    let vx: Node<'float'>;
    let vz: Node<'float'>;
    if (sp.motion === 'fall') {
        // Chute en boucle depuis la couronne ; une dérive qui balance.
        const k = fract(time.mul(0.08).add(seed));
        offset = vec3(sin(t).mul(0.8).add(k.mul(2)), k.mul(-6), cos(t.mul(0.8)).mul(0.8));
        vx = cos(t);
        vz = sin(t.mul(0.8)).negate();
    } else {
        const r = float(sp.radius);
        const bob = sp.motion === 'circle' ? sin(t.mul(0.5)).mul(2) : sin(t.mul(2.3)).mul(0.3);
        offset = vec3(sin(t.mul(0.7)).mul(r), bob, cos(t.mul(0.5)).mul(r));
        vx = cos(t.mul(0.7)).mul(0.7);
        vz = sin(t.mul(0.5)).mul(-0.5);
    }
    const yaw = atan(vx, vz);
    const turned = vec3(
        local.x.mul(cos(yaw)).add(local.z.mul(sin(yaw))),
        local.y,
        local.z.mul(cos(yaw)).sub(local.x.mul(sin(yaw)))
    );
    return home.add(offset).add(turned);
}

function flockMesh(sp: Species, flock: Flock, time: UniformNode<'float', number>): THREE.InstancedMesh | null {
    const count = flock.seeds.length;
    if (!count) return null;
    const geometry = wingGeometry(sp.size);
    const home = instancedBufferAttribute(
        new THREE.InstancedBufferAttribute(new Float32Array(flock.homes), 3)
    ) as unknown as Node<'vec3'>;
    const seed = instancedBufferAttribute(
        new THREE.InstancedBufferAttribute(new Float32Array(flock.seeds), 1)
    ) as unknown as Node<'float'>;
    const tint = instancedBufferAttribute(
        new THREE.InstancedBufferAttribute(new Float32Array(flock.tints), 3)
    ) as unknown as Node<'vec3'>;
    const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6, alphaTest: 0.4 });
    const tex = texture(sp.texture, uv()) as unknown as Node<'vec4'>;
    material.colorNode = vec4(tex.rgb.mul(tint), tex.a);
    material.normalNode = transformNormalToView(vec3(0, 1, 0));
    material.positionNode = animate(sp, time, home, seed);
    // Une feuille qui finit sa chute s'efface (taille réduite près du sol) : pas de feuille posée sur Brin.
    if (sp.motion === 'fall') material.opacityNode = smoothstep(1, 0.85, fract(time.mul(0.08).add(seed)));
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.userData['noAO'] = true;
    return mesh;
}

const BUTTERFLY_TINTS = ['#ffd04a', '#ff9a3c', '#f5f1e6', '#9cc6ff', '#ff8fb1'];

/** Les vols et les chutes, d'après le décor (papillons, libellules) et les arbres (feuilles qui tombent). */
function flocks(decor: readonly Decor[]): Record<'butterfly' | 'dragonfly' | 'bird' | 'leaf', Flock> {
    const rnd = seeded(91);
    const out = {
        butterfly: { homes: [], seeds: [], tints: [] } as Flock,
        dragonfly: { homes: [], seeds: [], tints: [] } as Flock,
        bird: { homes: [], seeds: [], tints: [] } as Flock,
        leaf: { homes: [], seeds: [], tints: [] } as Flock,
    };
    const push = (f: Flock, x: number, y: number, z: number, tint: THREE.Color) => {
        f.homes.push(x, y, z);
        f.seeds.push(rnd());
        f.tints.push(tint.r, tint.g, tint.b);
    };
    const tint = new THREE.Color();
    for (const d of decor) {
        if (d.type === 'butterflies')
            for (let i = 0; i < 3; i += 1)
                push(
                    out.butterfly,
                    d.x + rnd() * 3,
                    d.y + rnd() * 0.8,
                    d.z + rnd() * 3,
                    tint.set(BUTTERFLY_TINTS[i % 5]!)
                );
        if (d.type === 'dragonflies')
            for (let i = 0; i < 3; i += 1)
                push(out.dragonfly, d.x, d.y + rnd() * 0.4, d.z + rnd() * 4, tint.setRGB(0.8, 1, 1));
        if ((d.type === 'tree' || d.type === 'birch') && rnd() < 0.6)
            for (let i = 0; i < 3; i += 1) {
                tint.setHSL(0.08 + rnd() * 0.08, 0.6, 0.45 + rnd() * 0.2);
                push(out.leaf, d.x + (rnd() - 0.5) * 2, d.y + 4.5 * (d.scale ?? 1), d.z + (rnd() - 0.5) * 2, tint);
            }
    }
    for (let i = 0; i < 14; i += 1) {
        const a = rnd() * Math.PI * 2;
        push(out.bird, 100 + Math.cos(a) * 90, 32 + rnd() * 14, Math.sin(a) * 70, tint.setRGB(1, 1, 1));
    }
    return out;
}

export interface Wildlife {
    update(time: number): void;
    dispose(): void;
}

export function createWildlife(scene: THREE.Scene, decor: readonly Decor[]): Wildlife {
    const time = uniform(0);
    const f = flocks(decor);
    const species: [Species, Flock][] = [
        [
            {
                texture: wingTexture('butterfly'),
                size: 0.16,
                flap: 16,
                amp: 1.1,
                speed: 0.6,
                radius: 2.2,
                motion: 'flutter',
            },
            f.butterfly,
        ],
        [
            {
                texture: wingTexture('dragonfly'),
                size: 0.2,
                flap: 40,
                amp: 0.35,
                speed: 1.4,
                radius: 3,
                motion: 'flutter',
            },
            f.dragonfly,
        ],
        [
            { texture: wingTexture('bird'), size: 1.1, flap: 5, amp: 0.45, speed: 0.12, radius: 18, motion: 'circle' },
            f.bird,
        ],
        [{ texture: wingTexture('leaf'), size: 0.1, flap: 0, amp: 0, speed: 0.9, radius: 0, motion: 'fall' }, f.leaf],
    ];
    const group = new THREE.Group();
    const textures: THREE.Texture[] = [];
    for (const [sp, flock] of species) {
        textures.push(sp.texture);
        const mesh = flockMesh(sp, flock, time);
        if (mesh) group.add(mesh);
    }
    scene.add(group);
    return {
        update(t) {
            time.value = t;
        },
        dispose() {
            scene.remove(group);
            group.traverse((o) => {
                if (o instanceof THREE.InstancedMesh) {
                    o.geometry.dispose();
                    (o.material as THREE.Material).dispose();
                    o.dispose();
                }
            });
            textures.forEach((t) => t.dispose());
        },
    };
}
