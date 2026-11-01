// Level scene construction: environment, lights, first chunks, rider, particles,
// trail and weather visuals for a freshly loaded level. Scene child order is part
// of the render order: keep it.
import * as THREE from 'three/webgpu';
import { createEnvironment } from '../../Environment.ts';
import { createParticles, createTrailPool, createWeatherParticles } from '../../Particles.ts';
import { createRider } from '../../Rider.ts';
import { EFFECT_TIERS, resolveEffectsTier, surfaceTextureSize } from '../../RenderQuality.ts';
import type { JourneyLevel, JourneyState } from '../State.ts';
import { createChunkInstances } from './chunkInstances.ts';
import { createFeatureMeshes } from './features.ts';
import { isMesh, required } from './helpers.ts';
import { updateChunks } from './chunks.ts';

function settingUniform(
    environment: NonNullable<JourneyState['environment']>,
    name: string
): { value: number } | undefined {
    return (environment.settings as Record<string, { value: number } | undefined>)[name];
}

export function createLevelScene(state: JourneyState, level: JourneyLevel) {
    // Surface maps are sized per level scene (the only tier input that is not live).
    const stage = required(state.stage, 'stage'),
        assets = required(state.assets, 'assets');
    const camera = required(state.camera, 'camera'),
        scene = required(state.scene, 'scene');
    const width = stage.clientWidth;
    const tier = state.performance ? resolveEffectsTier(state.performance, state.settings, width) : EFFECT_TIERS.full;
    const environment = createEnvironment(level, surfaceTextureSize(tier, width), assets.sky, assets);
    state.environment = environment;
    environment.resize(stage.clientWidth, stage.clientHeight);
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
    // Parallax far layers replace the per-chunk distant ridges (Environment.js).
    if (environment.parallaxMeshes) scene.add(...environment.parallaxMeshes);
    createChunkInstances(state, level);
    createFeatureMeshes(state, level);
    updateChunks(state);
    state.shadow = null;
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
        if (name === 'fogDensity' && fog && 'density' in fog) fog.density = value * (environment.fogScale ?? 1);
    }
}
