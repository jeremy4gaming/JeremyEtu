// Landscape: the rock material, the three layers of distant ridges, and the parallax layers.
import * as THREE from 'three/webgpu';
import { float, instanceColor, positionLocal, positionWorld, cos, sin, mix, uniform, vec3 } from 'three/tsl';
import { createSurfaceTextures } from '../surface-textures.ts';
import { PARALLAX_FACTORS, PARALLAX_TILE, PARALLAX_TILES, parallaxLayout } from '../time-of-day.ts';
import type { JourneyAssets } from '../assets.ts';
import type { GroundSurfaces } from './ground.ts';
import type { Look, ParallaxMesh, ViewCamera } from './types.ts';
import type { SharedUniforms, WeatherUniforms } from './uniforms.ts';
import { required } from '../../shared/required.ts';

export function createLandscape(
    textureSize: number,
    lookA: Look,
    shared: SharedUniforms,
    weatherLook: WeatherUniforms,
    ground: Pick<GroundSurfaces, 'waveX'>,
    assets: JourneyAssets | undefined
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

    // The three existing GLB ridges share a material with Cliff_fill. Never tint
    // that template: one material per depth is owned here and reused by all chunks.
    // Far is closest to the horizon; the near silhouette is the darkest.
    const ridgeDays = lookA.ridgeDays.map((color) => uniform(color.clone()));
    const ridgeNights = lookA.ridgeNights.map((color) => uniform(color.clone()));
    const ridgeMaterials = ridgeDays.map((day, index) => {
        const material = new THREE.MeshBasicNodeMaterial({ fog: true, toneMapped: true });
        // Weather: haze / storm-front veil (0 = the historical colour).
        material.colorNode = mix(
            mix(day, required(ridgeNights[index], 'ridgeNights[index]'), shared.nightFactor),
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
        // Chunk teardown skips shared materials; dispose of environment.ts owns these.
        material.userData['sharedJourneyAsset'] = true;
        return material;
    });

    // Parallax far layers (see PARALLAX_FACTORS): created once per environment
    // when the landscape GLB is given; World adds them to the scene and stops
    // streaming per-chunk ridges. Instance matrices are fixed tile offsets; only
    // mesh.position.x and count change per frame (no upload).
    const parallaxMeshes = assets?.landscape
        ? ridgeMaterials.map((material, layer) => {
              const template = assets.landscape.getObjectByName(`Distant_ridge_${layer}`) as THREE.Mesh | undefined;
              if (!template?.geometry) return null;
              const mesh = new THREE.InstancedMesh(template.geometry, material, PARALLAX_TILES);
              const tile = new THREE.Matrix4();
              for (let i = 0; i < PARALLAX_TILES; i++)
                  mesh.setMatrixAt(i, tile.makeTranslation(i * PARALLAX_TILE, 0, 0));
              mesh.instanceMatrix.needsUpdate = true;
              mesh.name = `Journey_parallax_${layer}`;
              mesh.count = 2;
              mesh.frustumCulled = false;
              mesh.userData['parallaxFactor'] = PARALLAX_FACTORS[layer];
              return mesh;
          })
        : null;
    const parallax =
        parallaxMeshes && parallaxMeshes.every((mesh): mesh is ParallaxMesh => !!mesh) ? parallaxMeshes : null;
    const parallaxScratch = { offset: 0, count: 0 };

    function updateParallax(camera: ViewCamera | null | undefined, distance: number) {
        if (!parallax) return;
        let cameraX = distance,
            left = -24,
            right = 24;
        if (camera?.isOrthographicCamera) {
            const zoom = camera.zoom || 1;
            cameraX = camera.position.x;
            left = camera.left / zoom;
            right = camera.right / zoom;
        }
        for (const [layer, mesh] of parallax.entries()) {
            parallaxLayout(
                cameraX,
                left,
                right,
                required(PARALLAX_FACTORS[layer], 'PARALLAX_FACTORS[layer]'),
                parallaxScratch
            );
            mesh.position.x = parallaxScratch.offset;
            mesh.count = parallaxScratch.count;
        }
    }

    return { rockBump, rockMaterial, rockTint, ridgeDays, ridgeNights, ridgeMaterials, parallax, updateParallax };
}

export type Landscape = ReturnType<typeof createLandscape>;
