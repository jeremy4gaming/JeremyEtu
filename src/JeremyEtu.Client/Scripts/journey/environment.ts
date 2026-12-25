// The environment of a level: sky, sand and rock materials, lights, palette of the biome, weather, and the
// transitions from one look to the next. The parts are in ./environment/; they are created here, in an order that
// matters.
import * as THREE from 'three/webgpu';
import type { JourneyAssets } from './assets.ts';
import { share } from './dispose.ts';
import { createBiomeMaterials } from './environment/biome.ts';
import { createFrame } from './environment/frame.ts';
import { createGroundSurfaces } from './environment/ground.ts';
import { createLandscape } from './environment/landscape.ts';
import { createLook, stoneBase, writeLook } from './environment/look.ts';
import { createSkyDome } from './environment/sky.ts';
import { createTransition } from './environment/transition.ts';
import { createWeather } from './environment/weather.ts';
import { FOG_DENSITY } from './environment/tuning.ts';
import type { EnvLevel, Look } from './environment/types.ts';
import { createSharedUniforms, createSkyLookUniforms, createWeatherUniforms } from './environment/uniforms.ts';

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

export function createEnvironment(level: EnvLevel, textureSize: number, assets: JourneyAssets) {
    const bottom = new THREE.Color(level.skyBottom);
    // Creation level: its stone is the reference of the rock tint (see writeLook).
    const baseStone = stoneBase(new THREE.Color(), level);
    const shared = createSharedUniforms();
    const weatherLook = createWeatherUniforms(level);
    const lookA = writeLook(createLook(), level, baseStone);
    const lookB = writeLook(createLook(), level, baseStone);
    const skyLook = createSkyLookUniforms(lookA, lookB);
    const { skyMesh, aspect } = createSkyDome(assets.sky, shared, weatherLook, skyLook);
    const ground = createGroundSurfaces(textureSize, lookA, shared, weatherLook);
    const landscape = createLandscape(textureSize, lookA, shared, weatherLook, ground, assets);
    const { hemisphere, sunlight } = createLights(lookA);
    const biome = createBiomeMaterials(lookA, ground.sandHighlight, assets);
    // The colour is a copy on the CPU of the sky at the horizon (linear space).
    const fog = new THREE.FogExp2(level.skyBottom, FOG_DENSITY);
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
    });
    const weather = createWeather({
        level,
        bottom,
        fog,
        weatherLook,
        sandLight: ground.sandLight,
        sunlight,
        hemisphere,
        biome,
    });
    const frame = createFrame({
        bottom,
        fog,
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

    // All the chunks wear them.
    const materials = [ground.sandMaterial, ground.sandWallMaterial, ground.skywayMaterial, landscape.rockMaterial];
    share(...materials);

    /** After the scene, which frees its own objects: the sky and the far layers are among them. */
    function dispose() {
        // The materials of the models stay: they get their colours back.
        biome.resetBiomeMaterials();
        skyMesh.removeFromParent();
        for (const resource of [...materials, ground.sandBump, landscape.rockBump, sunlight.shadow]) resource.dispose();
    }

    return {
        shared,
        skyMesh,
        sandMaterial: ground.sandMaterial,
        sandWallMaterial: ground.sandWallMaterial,
        skywayMaterial: ground.skywayMaterial,
        rockMaterial: landscape.rockMaterial,
        /** The far layers follow the camera: the scene holds them, not the chunks. */
        parallaxMeshes: landscape.parallax,
        hemisphere,
        sunlight,
        fog,
        /** Time of day, written again on each update. */
        clock: frame.clock,
        /** Read by the weather particles. */
        weatherColors: weather.weatherColors,
        // On each image: the weather, then the update.
        setWeather: weather.setWeather,
        update: frame.update,
        resize: frame.resize,
        // Voyage: from one landscape to the next, and the time of the chapters.
        setTransition: transition.setTransition,
        adoptLevel: transition.adoptLevel,
        setTimeOverride: frame.setTimeOverride,
        dispose,
    };
}
