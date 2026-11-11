import * as THREE from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    attribute,
    diffuseColor,
    float,
    materialColor,
    materialEmissive,
    positionGeometry,
    positionLocal,
    sin,
    vec3,
    vec4,
} from 'three/tsl';
import type { SceneryUniforms } from './Types.ts';
import { dotTexture, leafAtlas, paintTexture, shimmerTexture } from './Textures.ts';

// ---------------------------------------------------------------------------------------------
// Materials: a few shared programs with wind sway / bobbing / twinkle and per-vertex glow driven by the aFx attribute.
// ---------------------------------------------------------------------------------------------
// Wind sway / bob run on the vertex stage from the per-vertex aFx attribute (x: weight, y: glow, z: phase), pre-instancing
// (these meshes are merged, not instanced). The time uniform is shared by every material of a scenery.
export function patchLit(
    material: MeshStandardNodeMaterial,
    uniforms: SceneryUniforms,
    { sway = 0, bob = 0, glow = 1.15 }: { sway?: number; bob?: number; glow?: number } = {}
): void {
    material.userData['fx'] = { sway: { value: sway }, bob: { value: bob }, glow: { value: glow } };
    const aFx = attribute('aFx', 'vec3');
    const time = uniforms.time as unknown as Node<'float'>;
    const phase = aFx.z.mul(6.2831853);
    const p = positionLocal;
    const dx = sway
        ? aFx.x
              .mul(sway)
              .mul(
                  sin(time.mul(1.25).add(phase).add(p.y.mul(0.22))).add(
                      sin(time.mul(2.9).add(phase.mul(1.7))).mul(0.45)
                  )
              )
        : float(0);
    const dy = bob ? aFx.x.mul(bob).mul(sin(time.mul(0.55).add(phase))) : float(0);
    material.positionNode = p.add(vec3(dx, dy, 0));
    material.emissiveNode = materialEmissive.add(diffuseColor.rgb.mul(aFx.y.mul(glow)));
}
export function patchFlat(
    material: MeshBasicNodeMaterial,
    uniforms: SceneryUniforms,
    { sway = 0, bob = 0, twinkle = 0 }: { sway?: number; bob?: number; twinkle?: number } = {}
): void {
    material.userData['fx'] = { sway: { value: sway }, bob: { value: bob }, twinkle: { value: twinkle } };
    const aFx = attribute('aFx', 'vec3');
    const time = uniforms.time as unknown as Node<'float'>;
    const phase = aFx.z.mul(6.2831853);
    const dx = sway ? aFx.x.mul(sway).mul(sin(time.mul(0.7).add(phase).add(positionGeometry.x.mul(0.12)))) : float(0);
    const dy = bob ? aFx.x.mul(bob).mul(sin(time.mul(0.55).add(phase))) : float(0);
    if (sway || bob) material.positionNode = positionLocal.add(vec3(dx, dy, 0));
    if (twinkle) {
        const shade = float(1).sub(
            float(twinkle).mul(
                sin(time.mul(aFx.x.mul(3).add(1.4)).add(aFx.z.mul(40)))
                    .mul(0.5)
                    .add(0.5)
            )
        );
        material.colorNode = materialColor.mul(vec4(shade, shade, shade, 1));
    }
}

export function createMaterials(theme: string, uniforms: SceneryUniforms) {
    const paint = paintTexture(theme);
    const ground = theme === 'galerie' ? paintTexture(theme, true) : paint;
    const atlas = leafAtlas();
    const dot = dotTexture();
    const shimmer = shimmerTexture();
    const lit = (extra: THREE.MeshStandardMaterialParameters) =>
        new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...extra });
    const terrain = lit({ map: ground });
    patchLit(terrain, uniforms, { sway: 0.05 });
    const solid = lit({ map: paint, fog: false });
    patchLit(solid, uniforms, { sway: 0.2 });
    const leaf = lit({
        map: atlas,
        side: THREE.DoubleSide,
        alphaTest: 0.5,
        alphaToCoverage: true,
        roughness: 0.78,
        fog: false,
    });
    patchLit(leaf, uniforms, { sway: 0.26 });
    const floating = lit({ map: paint, fog: false });
    patchLit(floating, uniforms, { bob: 0.32 });
    const glass = lit({ roughness: 0.3, metalness: 0.1, fog: false });
    patchLit(glass, uniforms, { sway: 0, bob: 0.22, glow: 1.5 });
    const unlit = (extra: THREE.MeshBasicMaterialParameters) =>
        new MeshBasicNodeMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, ...extra });
    const flat = unlit({});
    patchFlat(flat, uniforms);
    const haze = unlit({ transparent: true, depthWrite: false });
    patchFlat(haze, uniforms);
    const glow = unlit({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    patchFlat(glow, uniforms);
    const ribbon = unlit({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
    });
    patchFlat(ribbon, uniforms, { sway: 1.8, bob: 0.5 });
    const sea = unlit({});
    patchFlat(sea, uniforms, { bob: 0.16 });
    const starMaterial = unlit({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    patchFlat(starMaterial, uniforms, { twinkle: 0.8 });
    const rays = unlit({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 1 });
    patchFlat(rays, uniforms);
    const water = new THREE.MeshBasicMaterial({
        map: shimmer,
        color: '#ffffff',
        opacity: 0.4,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
    });
    const dots = new THREE.MeshBasicMaterial({
        map: dot,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
    });
    const textures = [...new Set([paint, ground, atlas, dot, shimmer])];
    const all = [terrain, solid, leaf, floating, glass, flat, haze, glow, ribbon, starMaterial, rays, sea, water, dots];
    return {
        terrain,
        solid,
        leaf,
        floating,
        glass,
        flat,
        haze,
        glow,
        ribbon,
        stars: starMaterial,
        rays,
        sea,
        water,
        dots,
        shimmer,
        textures,
        all,
    };
}

export type Materials = ReturnType<typeof createMaterials>;
