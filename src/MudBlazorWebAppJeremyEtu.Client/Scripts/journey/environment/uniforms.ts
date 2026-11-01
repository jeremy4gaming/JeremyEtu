// Uniforms partagés de l'environnement : facteurs d'horloge, termes météo et emplacements de palette du ciel.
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

// Emplacements de palette et poids du ciel unifié (voir look.writeLook).
// Les uniforms de couleur partagent volontairement les objets Color du look.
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
