// Landscape: the rock material, the three layers of distant ridges, and the parallax layers.
import * as THREE from 'three/webgpu';
import {
    float,
    instanceColor,
    positionLocal,
    positionWorld,
    cos,
    sin,
    mix,
    smoothstep,
    uniform,
    vec3,
} from 'three/tsl';
import { createSurfaceTextures } from '../surface-textures.ts';
import { PARALLAX_FACTORS, PARALLAX_TILE, PARALLAX_TILES, parallaxLayout, parallaxLift } from '../time-of-day.ts';
import type { JourneyAssets } from '../assets.ts';
import type { GroundSurfaces } from './ground.ts';
import type { Look } from './types.ts';
import type { SharedUniforms, WeatherUniforms } from './uniforms.ts';
import { requiredNode } from '../../shared/meshes.ts';
import { required } from '../../shared/required.ts';

export function createLandscape(
    textureSize: number,
    lookA: Look,
    shared: SharedUniforms,
    weatherLook: WeatherUniforms,
    ground: Pick<GroundSurfaces, 'waveX'>,
    assets: JourneyAssets
) {
    const { waveX } = ground;
    const rockBump = createSurfaceTextures('rock', textureSize);
    const rockMaterial = new THREE.MeshStandardNodeMaterial({
        roughness: 0.87,
        metalness: 0.03,
        flatShading: true,
        bumpMap: rockBump,
        bumpScale: 0.12,
    });
    const rockVeins = sin(positionWorld.y.mul(7.2).add(sin(waveX(2.4)).mul(1.3)));
    const rockSpeckle = sin(waveX(23).add(positionWorld.y.mul(11))).mul(
        cos(positionWorld.z.mul(17).sub(positionWorld.y.mul(19)))
    );
    // Rail instance colours come from the creation level; the tint (exactly 1
    // for that level) moves them toward the current biome's stone.
    const rockTint = uniform(lookA.rockTint.clone());
    rockMaterial.colorNode = instanceColor
        .mul(float(0.82).add(rockVeins.mul(0.13)).add(rockSpeckle.mul(0.055)))
        .mul(mix(vec3(1), vec3(0.47, 0.59, 0.84), shared.nightFactor.mul(0.6)))
        .mul(rockTint);

    // The ridges of the model share a material with Cliff_fill: each depth has its own here instead.
    // Far is closest to the horizon; the near silhouette is the darkest.
    const ridgeDays = lookA.ridgeDays.map((color) => uniform(color.clone()));
    const ridgeNights = lookA.ridgeNights.map((color) => uniform(color.clone()));
    const ridgeMaterials = ridgeDays.map((day, index) => {
        const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
        // Mist lies at the foot of the ridges.
        const mist = smoothstep(5, -5, positionLocal.y).mul(0.45).add(0.9);
        // The veil of the haze and of the front of a storm.
        material.colorNode = mix(
            mix(day, required(ridgeNights[index], 'ridgeNights[index]'), shared.nightFactor).mul(mist),
            weatherLook.ridgeVeilColor,
            required(weatherLook.ridgeVeil[index], 'ridgeVeil[index]')
        );
        // Heat shimmer on the far layers only (a vertex wobble, + 0 without heat).
        if (index < 2) {
            material.positionNode = positionLocal.add(
                vec3(
                    sin(positionLocal.y.mul(1.7).add(positionLocal.x.mul(0.35)).add(shared.time.mul(2.4))).mul(
                        weatherLook.heat.mul(index === 0 ? 0.12 : 0.07)
                    ),
                    0,
                    0
                )
            );
        }
        return material;
    });

    // The far layers, as long as the landscape lives. The matrices are fixed tile offsets: only the position and the count
    // change from one image to the next (no upload).
    const tile = new THREE.Matrix4();
    const parallax = ridgeMaterials.map((material, layer) => {
        const { geometry } = requiredNode(assets.landscape, `Distant_ridge_${layer}`) as THREE.Mesh;
        const mesh = new THREE.InstancedMesh(geometry, material, PARALLAX_TILES);
        for (let i = 0; i < PARALLAX_TILES; i++) mesh.setMatrixAt(i, tile.makeTranslation(i * PARALLAX_TILE, 0, 0));
        mesh.count = 2;
        mesh.frustumCulled = false;
        return mesh;
    });
    const parallaxScratch = { offset: 0, count: 0 };

    function updateParallax(camera: THREE.OrthographicCamera) {
        for (const [layer, mesh] of parallax.entries()) {
            const factor = required(PARALLAX_FACTORS[layer], 'PARALLAX_FACTORS[layer]');
            const { left, right, zoom, position } = camera;
            parallaxLayout(position.x, left / zoom, right / zoom, factor, parallaxScratch);
            mesh.position.set(parallaxScratch.offset, parallaxLift(position.y, factor), 0);
            mesh.count = parallaxScratch.count;
        }
    }

    return { rockBump, rockMaterial, rockTint, ridgeDays, ridgeNights, parallax, updateParallax };
}

export type Landscape = ReturnType<typeof createLandscape>;
