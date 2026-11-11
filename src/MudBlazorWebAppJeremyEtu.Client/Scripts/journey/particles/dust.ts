import * as THREE from 'three/webgpu';
import type { ColorRepresentation } from 'three/webgpu';
import { uniform, uv, length, vec2, smoothstep } from 'three/tsl';
import type { ThreeLib } from './types.ts';
import { required } from '../../shared/required.ts';

// Rider dust: 72 soft discs trailing the board, one draw call.
// V4 (VfxAgent audit): the matrices are written straight into the instance array
// (scale diagonal + translation, same numbers as the old Object3D.updateMatrix path),
// and the mesh is anchored at the rider for float32 precision far down the track.
export const DUST_COUNT = 72;
const DUST_SWAY = Float64Array.from({ length: DUST_COUNT }, (_, index) => Math.sin(index * 12.1));

export function createParticles(level: { accentColor: ColorRepresentation }, three: ThreeLib = THREE) {
    const count = DUST_COUNT;
    const geometry = new three.PlaneGeometry(1, 1);
    const material = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: three.DoubleSide,
        fog: false,
    });
    const opacity = uniform(0.55);
    material.colorNode = uniform(new three.Color(level.accentColor));
    material.opacityNode = smoothstep(0.5, 0.12, length(uv().sub(vec2(0.5)))).mul(opacity);
    const points = new three.InstancedMesh(geometry, material, count);
    points.frustumCulled = false;
    if (three.DynamicDrawUsage !== undefined) points.instanceMatrix.setUsage?.(three.DynamicDrawUsage);
    const matrices = points.instanceMatrix.array;
    matrices.fill(0);
    for (let index = 0; index < count; index++) matrices[index * 16 + 15] = 1;
    const clock = new Float64Array(1); // no boxed closure double per frame
    function update(x: number, y: number, deltaTime: number, speed: number, airborne: boolean, nightFactor: number) {
        clock[0] = required(clock[0], 'clock[0]') + deltaTime * (airborne ? 0.4 : 1.0);
        const origin = required(clock[0], 'clock[0]');
        const back = airborne ? 2 : 1 + speed * 0.45;
        points.position.set(x, y, 0);
        for (let index = 0; index < count; index++) {
            const age = (origin + index / count) % 1;
            const scale = 0.045 + age * 0.035;
            const offset = index * 16;
            matrices[offset] = scale;
            matrices[offset + 5] = scale;
            matrices[offset + 10] = scale;
            matrices[offset + 12] = -age * back - 0.6;
            matrices[offset + 13] =
                -0.35 + age * (0.25 + (index % 4) * 0.06) + required(DUST_SWAY[index], 'DUST_SWAY[index]') * age * 0.18;
            matrices[offset + 14] = -0.4 + (index % 7) * 0.03;
        }
        points.instanceMatrix.needsUpdate = true;
        opacity.value = (airborne ? 0.24 : 0.55) * (1 - nightFactor * 0.42);
    }
    function dispose() {
        geometry.dispose();
        material.dispose();
    }
    return { points, update, dispose };
}
