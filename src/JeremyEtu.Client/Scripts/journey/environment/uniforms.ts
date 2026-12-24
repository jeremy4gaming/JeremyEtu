// Shared uniforms of the environment: factors of the clock, weather terms, and palette slots of the sky.
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { EnvLevel, Look } from './types.ts';

export function createSharedUniforms() {
    return {
        time: uniform(0),
        nightFactor: uniform(0),
        sunsetFactor: uniform(0),
        // Rose horizon glow while night lifts (0 for the first 3255 u of a run).
        dawnFactor: uniform(0),
        sunIntensity: uniform(2),
        sunDirection: uniform(new THREE.Vector3(-0.45, 0.65, 0.6).normalize()),
    };
}

export function createWeatherUniforms(level: EnvLevel) {
    return {
        haze: uniform(0),
        hazeColor: uniform(new THREE.Color(level.skyBottom)),
        veil: uniform(0),
        front: uniform(0),
        frontColor: uniform(new THREE.Color(level.midColor)),
        heat: uniform(0),
        beacon: uniform(0),
        ridgeVeil: [uniform(0), uniform(0), uniform(0)],
        ridgeVeilColor: uniform(new THREE.Color(level.skyBottom)),
    };
}

// Palette slots and weights of the sky (see look.writeLook). The colour uniforms share the Color objects of the look
// on purpose.
export function createSkyLookUniforms(lookA: Look, lookB: Look) {
    return {
        topA: uniform(lookA.top),
        topB: uniform(lookB.top),
        bottomA: uniform(lookA.bottom),
        bottomB: uniform(lookB.bottom),
        blend: uniform(0),
        // CPU-blended scalars (A -> B by the sky weight), rewritten by applyPalette().
        cloudScale: uniform(lookA.cloudScale),
        starAmount: uniform(lookA.starAmount),
        moonAmount: uniform(lookA.moonAmount),
    };
}

export type SharedUniforms = ReturnType<typeof createSharedUniforms>;
export type WeatherUniforms = ReturnType<typeof createWeatherUniforms>;
export type SkyLookUniforms = ReturnType<typeof createSkyLookUniforms>;
