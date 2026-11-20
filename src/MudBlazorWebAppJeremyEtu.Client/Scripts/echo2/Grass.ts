// Herbe dense du Bois des Sources : des dizaines de milliers de brins (un seul maillage instancié), plantés sur le
// dessus des terres, plus courts sur le chemin (herbe foulée), plus hauts et plus sombres au pied des arbres. Chaque
// brin se courbe, varie de teinte (quelques touffes sèches), et le vent le balance par vagues dans le shader. Les
// normales pointent vers le haut : l'herbe prend la lumière du sol qu'elle couvre (aspect velouté, pas de facettes).

import * as THREE from 'three';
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

export interface Grass {
    update(time: number): void;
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
    const time = { value: 0 };
    const tops = solids.filter((b) => (b.kind === 'isle' || b.kind === 'cliff' || b.kind === 'crown') && b.w * b.d > 8);
    const area = tops.reduce((a, b) => a + b.w * b.d, 0);
    const count = Math.min(160_000, Math.round(area * density));
    const geometry = bladeGeometry();
    const material = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.9, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
        shader.uniforms['uTime'] = time;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', 'uniform float uTime;\nvarying float vTip;\n#include <common>')
            .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                vTip = uv.y;
                vec3 root = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
                float wave = sin(uTime * 1.8 + root.x * 0.35 + root.z * 0.25) * 0.5
                           + sin(uTime * 3.1 + root.x * 1.3 - root.z * 0.7) * 0.2;
                float bend = uv.y * uv.y;
                transformed.x += (wave * 0.32 + 0.12) * bend;
                transformed.z += (cos(uTime * 1.4 + root.z * 0.5) * 0.12) * bend;`
            );
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', 'varying float vTip;\n#include <common>')
            // Les deux faces du brin gardent la normale vers le haut (sinon le dos s'assombrit en « dents » noires).
            .replace(
                '#include <normal_fragment_begin>',
                '#include <normal_fragment_begin>\n normal = normalize(vNormal);'
            )
            .replace(
                '#include <color_fragment>',
                `#include <color_fragment>
                diffuseColor.rgb *= mix(0.42, 1.05, vTip); // pied un peu dans l'ombre, pointe claire`
            );
    };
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
            q.setFromAxisAngle(up, random() * Math.PI * 2);
            m.compose(new THREE.Vector3(x, top, z), q, new THREE.Vector3(0.8 + random() * 0.6, height, 1));
            mesh.setMatrixAt(placed, m);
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
        update(t) {
            time.value = t;
        },
        dispose() {
            scene.remove(mesh);
            geometry.dispose();
            material.dispose();
            mesh.dispose();
        },
    };
}
