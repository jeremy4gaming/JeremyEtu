// Level scene construction: environment, lights, rider, particles, trail and weather
// visuals for a freshly loaded level. The first chunks come with resetPlayer of
// simulation.ts. Scene child order is part of the render order: keep it.
import * as THREE from 'three/webgpu';
import { required } from '../../../shared/required.ts';
import { createEnvironment } from '../../environment.ts';
import { createParticles, createTrailPool, createWeatherParticles } from '../../particles.ts';
import { createRider } from '../../rider.ts';
import { EFFECT_TIERS, resolveEffectsTier, surfaceTextureSize } from '../../render-quality.ts';
import type { JourneyLevel, JourneyState } from '../state.ts';
import { createChunkInstances } from './chunk-instances.ts';
import { createFeatureMeshes } from './features.ts';
import { isMesh } from '../../../shared/meshes.ts';

function settingUniform(
    environment: NonNullable<JourneyState['environment']>,
    name: string
): { value: number } | undefined {
    return (environment.settings as Record<string, { value: number } | undefined>)[name];
}

export function createLevelScene(state: JourneyState, level: JourneyLevel) {
    // Surface maps are sized per level scene (the only tier input that is not live).
    const assets = required(state.assets, 'assets');
    const camera = required(state.camera, 'camera'),
        scene = required(state.scene, 'scene');
    const { width, height } = state.size;
    const tier = resolveEffectsTier(state.performance, state.settings.graphics, width);
    const environment = createEnvironment(level, surfaceTextureSize(tier, width), assets.sky, assets);
    state.environment = environment;
    environment.resize(width, height);
    for (const [name, value] of Object.entries(state.art)) {
        const uniformNode = settingUniform(environment, name);
        if (uniformNode) uniformNode.value = value;
    }
    camera.add(environment.skyMesh);
    scene.add(camera);
    buildWorld(state, level);
    const particles = createParticles(level);
    state.particles = particles;
    scene.add(particles.points);
    const trailGeometry = new THREE.TetrahedronGeometry(0.12, 0);
    const trailMaterial = new THREE.MeshBasicMaterial({ color: level.accentColor, transparent: true, opacity: 0.42 });
    state.trailGeometry = trailGeometry;
    state.trailMaterial = trailMaterial;
    state.trailPool = createTrailPool(THREE, scene, trailGeometry, trailMaterial);
    // Weather visuals: created once per level at full capacity, hidden (0 draws)
    // in clear weather; the effects tier limits the live counts every frame.
    const weatherParticles = createWeatherParticles(THREE, {
        streaks: EFFECT_TIERS.full.streaks,
        banks: EFFECT_TIERS.full.banks,
    });
    state.weatherParticles = weatherParticles;
    weatherParticles.setLimits(tier.streaks, tier.banks);
    scene.add(...weatherParticles.meshes);
}

function buildWorld(state: JourneyState, level: JourneyLevel) {
    const scene = required(state.scene, 'scene'),
        environment = required(state.environment, 'environment');
    scene.fog = new THREE.FogExp2(level.skyBottom, state.art.fogDensity);
    scene.add(environment.hemisphere, environment.sunlight, environment.sunlight.target);
    // Parallax far layers replace the per-chunk distant ridges (environment.ts).
    if (environment.parallaxMeshes) scene.add(...environment.parallaxMeshes);
    createChunkInstances(state, level);
    createFeatureMeshes(state, level);
    const rider = createRider(level.accentColor, required(state.assets, 'assets').rider);
    state.rider = rider;
    rider.traverse((child) => {
        if (isMesh(child)) child.castShadow = true;
    });
    scene.add(rider);
}

export function setArtSetting(state: JourneyState, name: string, value: number) {
    if (!Object.hasOwn(state.art, name) || !Number.isFinite(value)) return;
    state.art[name as keyof JourneyState['art']] = value;
    const environment = state.environment;
    if (environment) {
        const uniformNode = settingUniform(environment, name);
        if (uniformNode) uniformNode.value = value;
        if (name === 'sunIntensity') environment.shared.sunIntensity.value = value;
        const fog = required(state.scene, 'scene').fog;
        if (name === 'fogDensity' && fog && 'density' in fog) fog.density = value * environment.fogScale;
    }
}
