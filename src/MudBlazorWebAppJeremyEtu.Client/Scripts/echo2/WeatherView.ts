// La météo à l'écran : fait avancer le cycle (Weather.ts) et en tire le ciel (nuages et voile, Clouds.ts), la lumière
// (soleil voilé et ombres des nuages, ambiance plus basse), la brume (plus grise et plus dense pendant l'averse),
// l'humidité des matières et les flaques (Wetness.ts), la pluie et sa carte de hauteur (Rain.ts, RainMap.ts).
// L'état est recopié dans `weather` (Weather.ts) pour le son. Rien ici ne touche à la simulation du jeu.

import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { createClouds } from './Clouds.ts';
import type { Quality } from './Materials.ts';
import { createRain } from './Rain.ts';
import { createRainMap } from './RainMap.ts';
import { createWeatherCycle, flashAt, nextLightning, weather, type WeatherMode, type WeatherState } from './Weather.ts';
import { puddles, rainClock, rainFall, rainHeights, shelterGain, skyTint, wetness } from './Wetness.ts';

/** Ce que le ciel couvert fait à la lumière (facteurs à pleine couverture). */
const OVERCAST = {
    sun: 0.18,
    sky: 0.5,
    ambient: 0.72,
    fogNear: 0.45,
    fogFar: 0.55,
    fog: new THREE.Color('#8f9a9a'),
};

export interface WeatherView {
    setQuality(quality: Quality): void;
    setMode(mode: WeatherMode): void;
    update(dt: number, eye: THREE.Vector3, look: THREE.Vector3): void;
    dispose(): void;
}

/**
 * Une valeur réglée ailleurs (base) que la météo module : si quelqu'un d'autre la change (ciel HDR chargé, panneau de
 * réglages), sa nouvelle valeur devient la base.
 */
function modulated(get: () => number, set: (v: number) => void) {
    let base = get();
    let written = base;
    return (factor: number) => {
        const now = get();
        if (Math.abs(now - written) > 1e-6) base = now;
        written = base * factor;
        set(written);
    };
}

export function createWeatherView(
    scene: THREE.Scene,
    renderer: THREE.WebGPURenderer,
    sun: THREE.DirectionalLight,
    hemisphere: THREE.HemisphereLight,
    mode: WeatherMode
): WeatherView {
    const cycle = createWeatherCycle(mode);
    weather.mode = mode;
    const clouds = createClouds(scene);
    // La pluie (calcul GPU, lecture de texture dans le calcul) demande le moteur WebGPU ; le repli WebGL 2 s'en passe.
    const gpuRain = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
    const rainMap = gpuRain ? createRainMap(scene, renderer) : null;
    const rain = gpuRain ? createRain(scene, renderer) : null;
    // Soleil : sa couleur (× intensité) voilée par le ciel couvert et par l'ombre des nuages au point éclairé.
    const sunTint = uniform(new THREE.Color());
    const sunDim = uniform(1);
    (sun as unknown as { colorNode: unknown }).colorNode = sunTint.mul(sunDim).mul(clouds.shadow);
    const env = modulated(
        () => scene.environmentIntensity,
        (v) => (scene.environmentIntensity = v)
    );
    const background = modulated(
        () => scene.backgroundIntensity,
        (v) => (scene.backgroundIntensity = v)
    );
    const hemi = modulated(
        () => hemisphere.intensity,
        (v) => (hemisphere.intensity = v)
    );
    const fog = scene.fog as THREE.Fog | null;
    const fogNear = fog
        ? modulated(
              () => fog.near,
              (v) => (fog.near = v)
          )
        : null;
    const fogFar = fog
        ? modulated(
              () => fog.far,
              (v) => (fog.far = v)
          )
        : null;
    const fogBase = new THREE.Color();
    const fogWritten = new THREE.Color(-1, -1, -1);
    const rainLight = new THREE.Color();
    const centre = new THREE.Vector3();
    let time = 0;
    let quality: Quality = 'high';
    // Éclairs pendant les fortes averses : un éclat bref du ciel et de l'ambiance ; le son suit (weather.lightning).
    let lightningIn = nextLightning(Math.random).wait;
    let flashAge = 10;
    if (new URLSearchParams(globalThis.location.search).has('debug'))
        Object.assign(globalThis, {
            __echo2weather: {
                cycle,
                rain,
                heights: rainHeights,
                /** Impose un état (essais) : `__echo2weather.set({ rain: 1, wetness: 1, overcast: 1, puddles: 1 })`. */
                set(s: Partial<WeatherState>) {
                    Object.assign(cycle.state, s);
                },
            },
        });

    const apply = (s: WeatherState, flash: number) => {
        const o = s.overcast;
        sunTint.value.copy(sun.color).multiplyScalar(sun.intensity);
        sunDim.value = 1 + (OVERCAST.sun - 1) * o;
        env((1 + (OVERCAST.ambient - 1) * o) * (1 + flash * 2.5));
        hemi((1 + (OVERCAST.ambient - 1) * o * 0.6) * (1 + flash * 3));
        background((1 + (OVERCAST.sky - 1) * o) * (1 + flash * 1.5));
        clouds.coverage.value = 0.32 + 0.6 * o;
        clouds.veil.value = Math.max(0, (o - 0.35) / 0.65);
        clouds.brightness.value = 1.5 - 0.75 * o;
        clouds.shadowStrength.value = 0.45 + 0.25 * o;
        if (fog) {
            if (!fog.color.equals(fogWritten)) fogBase.copy(fog.color);
            fog.color.copy(fogBase).lerp(OVERCAST.fog, o * 0.8);
            fogWritten.copy(fog.color);
            fogNear!(1 + (OVERCAST.fogNear - 1) * s.rain);
            fogFar!(1 + (OVERCAST.fogFar - 1) * (o * 0.4 + s.rain * 0.6));
        }
        wetness.value = s.wetness;
        puddles.value = s.puddles;
        rainFall.value = s.rain;
        rainClock.value = time;
        Object.assign(weather, s);
        weather.mode = cycle.mode;
        // Les gouttes renvoient la lumière du ciel (la brume en donne la couleur moyenne).
        rainLight.copy(fog?.color ?? OVERCAST.fog).multiplyScalar(1.6);
        skyTint.value.copy(fog?.color ?? OVERCAST.fog).multiplyScalar(1.1 - 0.3 * o);
    };

    return {
        setQuality(q) {
            quality = q;
            rainMap?.setQuality(q);
            rain?.setQuality(q);
        },
        setMode(m) {
            cycle.setMode(m);
        },
        update(dt, eye, look) {
            time += dt;
            const s = cycle.update(dt);
            flashAge += dt;
            if (s.rain > 0.75) {
                lightningIn -= dt;
                if (lightningIn <= 0) {
                    const next = nextLightning(Math.random);
                    lightningIn = next.wait;
                    flashAge = 0;
                    weather.lightning += 1;
                    weather.lightningDistance = next.distance;
                }
            }
            // Un éclair lointain éclaire moins.
            apply(s, flashAt(flashAge) * Math.min(1, 1200 / weather.lightningDistance));
            clouds.update(dt, eye);
            // Volume de pluie un peu devant la caméra (là où l'on regarde).
            const fx = look.x - eye.x;
            const fz = look.z - eye.z;
            const k = 10 / (Math.hypot(fx, fz) || 1);
            centre.set(eye.x + fx * k, eye.y, eye.z + fz * k);
            // La carte sert aux gouttes et à l'abri des arbres (surfaces encore mouillées) ; au sec, plus du tout.
            if (rainMap && (s.rain > 0.01 || s.wetness > 0.02)) rainMap.update(centre.x, centre.z);
            else shelterGain.value = 0;
            rain?.update(dt, time, centre.x, centre.y, centre.z, s.rain * (quality === 'low' ? 0.6 : 1), rainLight);
        },
        dispose() {
            (sun as unknown as { colorNode: unknown }).colorNode = undefined;
            rain?.dispose();
            rainMap?.dispose();
            clouds.dispose();
            Object.assign(weather, { overcast: 0, rain: 0, wetness: 0, puddles: 0 });
            wetness.value = puddles.value = rainFall.value = 0;
        },
    };
}
