// Herbe dense du Bois des Sources : des dizaines de milliers de brins (un seul maillage instancié), plantés sur le
// dessus des terres, plus courts sur le chemin (herbe foulée), plus hauts et plus sombres au pied des arbres. Chaque
// brin se courbe, varie de teinte (quelques touffes sèches), et le vent le balance par vagues dans le shader. Les
// normales pointent vers le haut : l'herbe prend la lumière du sol qu'elle couvre (aspect velouté, pas de facettes).

import * as THREE from 'three/webgpu';
import type { UniformNode } from 'three/webgpu';
import {
    abs,
    attribute,
    cos,
    float,
    length,
    max,
    mix,
    positionLocal,
    sin,
    smoothstep,
    transformNormalToView,
    uniform,
    uv,
    vec3,
    vec4,
} from 'three/tsl';
import type { Solid } from './Room.ts';
import { noise } from './Terrain.ts';

/** Un brin : ruban effilé de 4 étages, base en (0, 0, 0), qui monte selon y (hauteur 1). */
function bladeGeometry(): THREE.BufferGeometry {
    const rows = 4;
    const positions: number[] = [];
    const uvs: number[] = [];
    for (let i = 0; i <= rows; i += 1) {
        const t = i / rows;
        const w = 0.024 * (1 - t) ** 0.9;
        positions.push(-w, t, 0, w, t, 0);
        uvs.push(0, t, 1, t);
    }
    const index: number[] = [];
    for (let i = 0; i < rows; i += 1) {
        const a = i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute(
        'normal',
        new THREE.Float32BufferAttribute(
            positions.map((_, i) => (i % 3 === 1 ? 1 : 0)),
            3
        )
    );
    g.setIndex(index);
    return g;
}

/**
 * Mouvement d'un brin (repère du brin, avant sa mise en place) : le vent le courbe par vagues ; près de Brin, il se
 * couche en s'écartant de lui. Le passage de Brin est calculé dans le monde puis ramené dans le repère tourné et
 * étiré du brin.
 */
function bladeMotion(time: UniformNode<'float', number>, player: UniformNode<'vec3', THREE.Vector3>) {
    const blade = attribute<'vec4'>('blade', 'vec4');
    const p = positionLocal;
    const bend = uv().y.mul(uv().y);
    const root = blade.xy;
    const wave = sin(time.mul(1.8).add(root.x.mul(0.35)).add(root.y.mul(0.25)))
        .mul(0.5)
        .add(sin(time.mul(3.1).add(root.x.mul(1.3)).sub(root.y.mul(0.7))).mul(0.2));
    const windX = wave.mul(0.32).add(0.12).mul(bend);
    const windZ = cos(time.mul(1.4).add(root.y.mul(0.5)))
        .mul(0.12)
        .mul(bend);
    // Passage de Brin : écarté de lui, et couché (jusqu'à 70 % plus bas), seulement s'il est à hauteur du brin.
    const away = root.sub(player.xz);
    const dist = length(away);
    const ground = blade.w;
    const near = float(1)
        .sub(smoothstep(0.3, 0.95, dist))
        .mul(float(1).sub(smoothstep(0.3, 0.9, abs(player.y.sub(ground)))));
    const dir = away.div(max(dist, 0.001));
    const push = near.mul(bend).mul(0.55);
    const yaw = blade.z;
    const c = cos(yaw);
    const s = sin(yaw);
    const localX = dir.x.mul(c).sub(dir.y.mul(s)).mul(push);
    const localZ = dir.x.mul(s).add(dir.y.mul(c)).mul(push);
    return p.add(vec3(windX.add(localX), near.mul(p.y).mul(-0.7), windZ.add(localZ)));
}

export interface Grass {
    /** Temps (vent) et position des pieds de Brin (l'herbe se couche sur son passage). */
    update(time: number, x: number, y: number, z: number): void;
    dispose(): void;
}

/**
 * `density` : brins par case² (0 : pas d'herbe). `onPath(x, z)` : vrai là où rien ne pousse (chemin, ruisseau).
 */
export function createGrass(
    scene: THREE.Scene,
    solids: readonly Solid[],
    density: number,
    onPath: (x: number, z: number) => boolean
): Grass {
    const time = uniform(0);
    const player = uniform(new THREE.Vector3(0, -99, 0));
    const tops = solids.filter((b) => (b.kind === 'isle' || b.kind === 'cliff' || b.kind === 'crown') && b.w * b.d > 8);
    const area = tops.reduce((a, b) => a + b.w * b.d, 0);
    const count = Math.min(160_000, Math.round(area * density));
    const geometry = bladeGeometry();
    // Par brin : pied (x, z), orientation et hauteur du sol (le vent et le passage de Brin en ont besoin dans le shader).
    const blades = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4);
    geometry.setAttribute('blade', blades);
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    material.positionNode = bladeMotion(time, player);
    // Les deux faces du brin gardent la normale vers le haut (sinon le dos s'assombrit en « dents » noires).
    material.normalNode = transformNormalToView(vec3(0, 1, 0));
    // Pied un peu dans l'ombre, pointe claire (la couleur de chaque brin vient de l'instance).
    material.colorNode = vec4(vec3(mix(float(0.42), float(1.05), uv().y)), 1);
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
    mesh.count = 0;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const color = new THREE.Color();
    const lush = new THREE.Color('#4a8530');
    const bright = new THREE.Color('#8fc04c');
    const dry = new THREE.Color('#b3a858');
    let placed = 0;
    let seed = 1;
    const random = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    for (const b of tops) {
        const n = Math.round(((b.w * b.d) / area) * count);
        const top = b.y + b.h;
        const rx = b.w / 2 - 0.15;
        const rz = b.d / 2 - 0.15;
        for (let i = 0; i < n && placed < count; i += 1) {
            // Tirage dans le rectangle arrondi du dessus (bords légèrement rentrés).
            const x = b.x + b.w / 2 + (random() * 2 - 1) * rx;
            const z = b.z + b.d / 2 + (random() * 2 - 1) * rz;
            const patch = noise(x * 0.25, z * 0.25);
            if (patch < 0.18) continue; // clairières de mousse rase
            if (onPath(x, z)) continue; // chemin : mousse rase, sans brins
            const height = (0.26 + patch * 0.42) * (0.7 + random() * 0.6);
            const yaw = random() * Math.PI * 2;
            q.setFromAxisAngle(up, yaw);
            m.compose(new THREE.Vector3(x, top, z), q, new THREE.Vector3(0.8 + random() * 0.6, height, 1));
            mesh.setMatrixAt(placed, m);
            blades.setXYZW(placed, x, z, yaw, top);
            color.copy(lush).lerp(bright, noise(x * 0.9 + 3, z * 0.9) * 0.9 + random() * 0.2);
            if (noise(x * 0.15 + 9, z * 0.15) > 0.72) color.lerp(dry, 0.55);
            mesh.setColorAt(placed, color);
            placed += 1;
        }
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (placed > 0) scene.add(mesh);
    return {
        update(t, x, y, z) {
            time.value = t;
            player.value.set(x, y, z);
        },
        dispose() {
            scene.remove(mesh);
            geometry.dispose();
            material.dispose();
            mesh.dispose();
        },
    };
}
