// Environnement d'un niveau du voyage : ciel, matériaux sable et roche, lumières, palette de biome,
// look météo et transitions de look A/B. Les parties vivent dans ./environment/ et sont
// câblées ici dans l'ordre de création historique ; ce fichier garde l'API publique.
import * as THREE from 'three/webgpu';
import type { JourneyAssets } from './Assets.ts';
import { biomeKind } from './WorldSequence.ts';
import { createBiomeMaterials } from './environment/biome.ts';
import { createFrame } from './environment/frame.ts';
import { createGroundSurfaces } from './environment/ground.ts';
import { createLandscape } from './environment/landscape.ts';
import { createLook, skywayFasciaFor, stoneBase, writeLook } from './environment/look.ts';
import { createSkyDome } from './environment/sky.ts';
import { createTransition } from './environment/transition.ts';
import { createWeather } from './environment/weather.ts';
import type { EnvironmentView, EnvLevel, Look } from './environment/types.ts';
import { createSharedUniforms, createSkyLookUniforms, createWeatherUniforms } from './environment/uniforms.ts';

export type {
    EnvLevel,
    LookColorKey,
    LookScalarKey,
    Look,
    LookWeights,
    ParallaxMesh,
    ViewCamera,
} from './environment/types.ts';

// Light colours and bases come from the look (ruins: cool, see writeLook).
function createLights(lookA: Look) {
    const hemisphere = new THREE.HemisphereLight(lookA.hemisphereSky, lookA.hemisphereGround, lookA.hemisphereBase);
    const sunlight = new THREE.DirectionalLight(lookA.directional, 2.4 * lookA.directionalScale);
    sunlight.position.set(-12, 18, 22);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(window.innerWidth >= 1000 ? 2048 : 1024, window.innerWidth >= 1000 ? 2048 : 1024);
    sunlight.shadow.camera.left = -18;
    sunlight.shadow.camera.right = 18;
    sunlight.shadow.camera.top = 16;
    sunlight.shadow.camera.bottom = -16;
    sunlight.shadow.camera.near = 1;
    sunlight.shadow.camera.far = 90;
    sunlight.shadow.bias = -0.00015;
    sunlight.shadow.normalBias = 0.035;
    return { hemisphere, sunlight };
}

// `assets` (optional) is the loaded GLB set; when given, biome material
// overrides are applied at once. Otherwise call applyBiomeMaterials(assets).
export function createEnvironment(
    level: EnvLevel,
    textureSize: number | undefined = 1024,
    skyAsset: THREE.Object3D,
    assets?: JourneyAssets
) {
    const bottom = new THREE.Color(level.skyBottom);
    const ruins = biomeKind(level.id) === 'ruins';
    // Creation level: its stone is the reference of the rock tint (see writeLook).
    const baseStone = stoneBase(new THREE.Color(), level);
    const shared = createSharedUniforms();
    const weatherLook = createWeatherUniforms(level);
    const lookA = writeLook(createLook(), level, baseStone);
    const lookB = writeLook(createLook(), level, baseStone);
    const skyLook = createSkyLookUniforms(lookA, lookB);
    const { skyMaterial, skyMesh, aspect } = createSkyDome(skyAsset, shared, weatherLook, skyLook);
    const ground = createGroundSurfaces(textureSize, lookA, shared, weatherLook);
    const landscape = createLandscape(textureSize, lookA, shared, weatherLook, ground, assets);
    const { hemisphere, sunlight } = createLights(lookA);
    const biome = createBiomeMaterials(lookA, ground.sandHighlight, assets);
    // Champs publiés sur l'environnement ; les transitions les réécrivent.
    const view: EnvironmentView = {
        fogScale: 1,
        skywayFascia: lookA.fascia,
        biome: ruins ? 'ruins' : 'default',
        levelId: level.id as string | null,
    };
    // Couleur du brouillard (espace de travail linéaire) : copie CPU du ciel à l'horizon.
    const fogColor = bottom.clone();
    const transition = createTransition({
        lookA,
        lookB,
        baseStone,
        skyLook,
        ground,
        landscape,
        hemisphere,
        sunlight,
        biome,
        view,
    });
    const weather = createWeather({
        level,
        bottom,
        fogColor,
        weatherLook,
        sandLight: ground.sandLight,
        sunlight,
        hemisphere,
        biome,
        view,
    });
    const frame = createFrame({
        bottom,
        fogColor,
        lookA,
        lookB,
        shared,
        skyLook,
        skyMesh,
        aspect,
        sunlight,
        hemisphere,
        transition,
        weather,
        landscape,
        ground,
    });

    // `?debug` seulement : les points d'accroche QA sur window.__JOURNEY_ENVIRONMENT__.
    const debugApi =
        typeof window !== 'undefined' && new URLSearchParams(window.location?.search ?? '').has('debug')
            ? {
                  setClockOffset: (value: unknown) => {
                      frame.debugClock.offset = Number(value) || 0;
                  },
                  setSkyLookB: transition.setSkyLookB,
                  setSkyBlend: transition.setSkyBlend,
                  swapSkyLooks: transition.swapSkyLooks,
                  setTransition: transition.setTransition,
                  adoptLevel: transition.adoptLevel,
                  setTimeOverride: frame.setTimeOverride,
                  snapshot: () => ({
                      ...frame.clock,
                      clockOffset: frame.debugClock.offset,
                      blend: transition.transition.blend,
                      skyBlend: skyLook.blend.value,
                      levelA: lookA.id,
                      levelB: transition.transition.live ? lookB.id : null,
                      settling: transition.transition.settling,
                      timeOverride: frame.timeOverride.target,
                      timeMix: frame.timeOverride.mix,
                      fog: `#${fogColor.getHexString()}`,
                      patternOrigin: ground.patternBase.value,
                      starAmount: skyLook.starAmount.value,
                      moonAmount: skyLook.moonAmount.value,
                      deckAmount: ground.deckAmount.value,
                      brass: biome.brass,
                      weather: weather.weatherInput.state ? { ...weather.weatherInput.state } : null,
                      fogScale: view.fogScale,
                      haze: weatherLook.haze.value,
                      front: weatherLook.front.value,
                      beacon: biome.beacon,
                      parallax: landscape.parallax
                          ? landscape.parallax.map((mesh) => ({ x: mesh.position.x, count: mesh.count }))
                          : null,
                  }),
              }
            : null;
    const debugWindow = window as Window & { __JOURNEY_ENVIRONMENT__?: unknown };
    if (debugApi) debugWindow.__JOURNEY_ENVIRONMENT__ = debugApi;

    function dispose() {
        // Shared GLB materials outlive the environment: restore before leaving.
        biome.resetBiomeMaterials();
        skyMesh.parent?.remove(skyMesh);
        skyMaterial.dispose();
        ground.sandMaterial.dispose();
        ground.sandWallMaterial.dispose();
        ground.skywayMaterial.dispose();
        landscape.rockMaterial.dispose();
        for (const mesh of landscape.parallax ?? []) {
            mesh.parent?.remove(mesh);
            // Frees the instance buffers; geometry (GLB) and material (below) are owned elsewhere.
            mesh.dispose();
        }
        for (const material of landscape.ridgeMaterials) material.dispose();
        ground.sandBump.dispose();
        landscape.rockBump.dispose();
        sunlight.shadow.dispose();
        if (debugApi && debugWindow.__JOURNEY_ENVIRONMENT__ === debugApi) delete debugWindow.__JOURNEY_ENVIRONMENT__;
    }

    const environment = Object.assign(view, {
        shared,
        skyMesh,
        sandMaterial: ground.sandMaterial,
        sandWallMaterial: ground.sandWallMaterial,
        skywayMaterial: ground.skywayMaterial,
        rockMaterial: landscape.rockMaterial,
        ridgeMaterials: landscape.ridgeMaterials,
        rockBump: landscape.rockBump,
        hemisphere,
        sunlight,
        update: frame.update,
        resize: frame.resize,
        dispose,
        applyBiomeMaterials: biome.applyBiomeMaterials,
        resetBiomeMaterials: biome.resetBiomeMaterials,
        // Time of day (read-only, rewritten each update) and the fog colour
        // (linear working space) for callers that own a fog of their own.
        clock: frame.clock,
        fogColor,
        setSkyLookB: transition.setSkyLookB,
        setSkyBlend: transition.setSkyBlend,
        swapSkyLooks: transition.swapSkyLooks,
        // R2b: continuous biome sequences and Voyage chapter times.
        setTransition: transition.setTransition,
        adoptLevel: transition.adoptLevel,
        setTimeOverride: frame.setTimeOverride,
        // R3 weather: setWeather(state.weather, fx) per frame; fogScale multiplies the
        // art fog density (1 in clear weather); weatherColors feed the particles.
        setWeather: weather.setWeather,
        weatherColors: weather.weatherColors,
        // Parallax far layers (null without the landscape GLB): World adds them to
        // the scene and drops the per-chunk ridges.
        parallaxMeshes: landscape.parallax,
        // Extra drop of the deck's back row (a visible front face) for the skyway
        // mesh builder: ruins 0.55, other biomes SKYWAY_FASCIA. Follows the
        // dominant look during a sequence; skywayFasciaFor(level) is per act.
        skywayFasciaFor,
        // Edge of the two single-channel surface bump maps (ISS-015, diagnostics).
        surfaceSize: textureSize,
        settings: {
            noiseStrength: ground.noiseStrength,
            detailStrength: ground.detailStrength,
            slopeInfluence: ground.slopeInfluence,
        },
    });
    return environment;
}
