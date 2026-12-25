// Level scene construction: environment, lights, rider, particles, trail and weather
// visuals for a freshly loaded level. The first chunks come with resetPlayer of
// simulation.ts. Scene child order is part of the render order: keep it.
import { required } from '../../../shared/required.ts';
import { createEnvironment } from '../../environment.ts';
import { createParticles, createTrailPool, createWeatherParticles } from '../../particles.ts';
import { createRider } from '../../rider.ts';
import { chooseEffects, EFFECT_TIERS, surfaceTextureSize } from '../../effects-tier.ts';
import type { JourneyLevel, JourneyState } from '../state.ts';
import { createChunkInstances } from './chunk-instances.ts';
import { createFeatureMeshes } from './features.ts';
import { isMesh } from '../../../shared/meshes.ts';

export function createLevelScene(state: JourneyState, level: JourneyLevel) {
    // Surface maps are sized per level scene (the only tier input that is not live).
    const assets = required(state.assets, 'assets');
    const camera = required(state.camera, 'camera'),
        scene = required(state.scene, 'scene');
    const { width, height } = state.size;
    const tier = chooseEffects(state);
    const environment = createEnvironment(level, surfaceTextureSize(tier, width), assets);
    state.environment = environment;
    environment.resize(width, height);
    camera.add(environment.skyMesh);
    scene.add(camera);
    buildWorld(state, level);
    const particles = createParticles(level);
    state.particles = particles;
    scene.add(particles.points);
    state.trailPool = createTrailPool(scene, level.accentColor);
    state.weatherParticles = createWeatherParticles(EFFECT_TIERS.full);
    scene.add(...state.weatherParticles.meshes);
}

function buildWorld(state: JourneyState, level: JourneyLevel) {
    const scene = required(state.scene, 'scene'),
        environment = required(state.environment, 'environment');
    scene.fog = environment.fog;
    scene.add(environment.hemisphere, environment.sunlight, environment.sunlight.target);
    scene.add(...environment.parallaxMeshes);
    createChunkInstances(state, level);
    createFeatureMeshes(state, level);
    const rider = createRider(level.accentColor, required(state.assets, 'assets').rider);
    state.rider = rider;
    rider.traverse((child) => {
        if (isMesh(child)) child.castShadow = true;
    });
    scene.add(rider);
}
