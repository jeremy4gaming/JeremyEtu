// Nuages de particules pour WebGPU : WebGPU ne dessine les points qu'à 1 pixel ; on dessine donc des sprites
// instanciés (un seul appel de dessin pour tout le nuage), face à la caméra, de taille fixe dans le monde (plus
// petits au loin, comme les anciens points). Positions, et au besoin taille et teinte, par particule.
//
//   const cloud = spriteCloud(200, { color: '#fff', size: 0.3, map: glow });
//   cloud.positions.set(...); cloud.touch();   // chaque image, après avoir écrit les positions

import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
    color as tslColor,
    float,
    instancedBufferAttribute,
    length,
    smoothstep,
    texture,
    uniform,
    uv,
    vec4,
} from 'three/tsl';

export interface SpriteCloudOptions {
    color?: THREE.ColorRepresentation;
    /** Taille dans le monde (cases), si aucune taille par particule. */
    size?: number;
    /** Texture de la particule ; sans elle, un disque doux. */
    map?: THREE.Texture;
    opacity?: number;
    additive?: boolean;
    /** Taille par particule (cases) et teinte par particule (r, g, b, opacité). */
    perSize?: boolean;
    perTint?: boolean;
}

export interface SpriteCloud {
    readonly object: THREE.Sprite;
    readonly positions: Float32Array;
    readonly sizes: Float32Array | null;
    readonly tints: Float32Array | null;
    /** Opacité d'ensemble (modifiable à chaque image). */
    readonly opacity: UniformNode<'float', number>;
    /** À appeler après avoir écrit les tableaux. */
    touch(): void;
    dispose(): void;
}

function dynamic(array: Float32Array, size: number): THREE.InstancedBufferAttribute {
    const a = new THREE.InstancedBufferAttribute(array, size);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
}

export function spriteCloud(count: number, o: SpriteCloudOptions = {}): SpriteCloud {
    const positions = new Float32Array(count * 3);
    const sizes = o.perSize ? new Float32Array(count) : null;
    const tints = o.perTint ? new Float32Array(count * 4) : null;
    const posAttr = dynamic(positions, 3);
    const sizeAttr = sizes ? dynamic(sizes, 1) : null;
    const tintAttr = tints ? dynamic(tints, 4) : null;
    const opacity = uniform(o.opacity ?? 1);
    const material = new THREE.PointsNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    material.positionNode = instancedBufferAttribute(posAttr);
    material.sizeNode = sizeAttr ? instancedBufferAttribute(sizeAttr) : float(o.size ?? 0.2);
    const tint = tintAttr ? (instancedBufferAttribute(tintAttr) as unknown as Node<'vec4'>) : vec4(1, 1, 1, 1);
    const shape = o.map
        ? (texture(o.map, uv()) as unknown as Node<'vec4'>)
        : vec4(1, 1, 1, smoothstep(0.5, 0.15, length(uv().sub(0.5))));
    const base = tslColor(new THREE.Color(o.color ?? '#ffffff'));
    material.colorNode = vec4(shape.rgb.mul(base).mul(tint.rgb), 1);
    material.opacityNode = shape.a.mul(tint.a).mul(opacity);
    const sprite = new THREE.Sprite(material);
    sprite.count = count;
    sprite.frustumCulled = false;
    sprite.userData['noAO'] = true;
    return {
        object: sprite,
        positions,
        sizes,
        tints,
        opacity,
        touch() {
            posAttr.needsUpdate = true;
            if (sizeAttr) sizeAttr.needsUpdate = true;
            if (tintAttr) tintAttr.needsUpdate = true;
        },
        dispose() {
            material.dispose();
        },
    };
}
