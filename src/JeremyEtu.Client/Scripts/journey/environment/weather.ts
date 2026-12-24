// Look of the weather: mist, storm front, density of the fog, and the colours that the particles read.
import * as THREE from 'three/webgpu';
import type { WeatherFx, WeatherState } from '../weather.ts';
import type { BiomeMaterials } from './biome.ts';
import { clamp01 } from './math.ts';
import { WEATHER_LOOK } from './tuning.ts';
import type { EnvironmentView, EnvLevel } from './types.ts';
import type { WeatherUniforms } from './uniforms.ts';
import { required } from '../../shared/required.ts';

export interface WeatherDeps {
    level: EnvLevel;
    bottom: THREE.Color;
    fogColor: THREE.Color;
    weatherLook: WeatherUniforms;
    sandLight: { readonly value: THREE.Color };
    sunlight: THREE.DirectionalLight;
    hemisphere: THREE.HemisphereLight;
    biome: BiomeMaterials;
    view: EnvironmentView;
}

// Sets `color` from an RGB triple of the tuning table (three components by construction).
function setTint(color: THREE.Color, rgb: readonly number[]) {
    return color.setRGB(required(rgb[0], 'rgb[0]'), required(rgb[1], 'rgb[1]'), required(rgb[2], 'rgb[2]'));
}

export function createWeather(deps: WeatherDeps) {
    const { level, bottom, fogColor, weatherLook, sandLight, sunlight, hemisphere, biome, view } = deps;
    // What `setWeather` receives (updateEnvironment of world.ts), and the colours of each frame.
    const weatherInput: { state: WeatherState | null; fx: WeatherFx | null; active: boolean } = {
        state: null,
        fx: null,
        active: false,
    };
    const clearFog = bottom.clone();
    const weatherScratch = new THREE.Color();
    const mistColor = new THREE.Color(),
        rainColor = new THREE.Color(),
        dustColor = new THREE.Color();
    // Read by the weather particles (createWeatherParticles of particles.ts).
    const weatherColors = {
        rain: new THREE.Color(0xdfe8f2),
        dust: new THREE.Color(level.midColor),
        haze: new THREE.Color(level.skyBottom),
    };

    // `state.weather` and the renderer strengths (createWeatherFx of weather.ts),
    // once per frame before update(). null / never called = clear weather.
    function setWeather(state: WeatherState | null | undefined, fx: WeatherFx | null | undefined) {
        weatherInput.state = state ?? null;
        weatherInput.fx = fx ?? null;
    }

    function resetWeather() {
        weatherInput.active = false;
        weatherLook.haze.value = 0;
        weatherLook.veil.value = 0;
        weatherLook.front.value = 0;
        weatherLook.heat.value = 0;
        weatherLook.beacon.value = 0;
        for (const veil of weatherLook.ridgeVeil) veil.value = 0;
        view.fogScale = 1;
        biome.clearBeacon();
    }

    // Weather over the clear-sky result of this frame (fog colour, lights): every
    // term is exactly neutral at zero strength. Allocation-free.
    function applyWeather(nightFactor: number) {
        const state = weatherInput.state,
            fx = weatherInput.fx;
        if (!state || !fx) {
            if (weatherInput.active) resetWeather();
            biome.setBeaconWeight(0, nightFactor);
            return;
        }
        weatherInput.active = true;
        const thin = fx.thin;
        const mist = fx.mist * thin,
            drizzle = fx.drizzle * thin,
            sand = fx.sandstorm * thin,
            heat = fx.heat;
        clearFog.copy(fogColor);
        const tint = WEATHER_LOOK;
        mistColor
            .copy(clearFog)
            .lerp(setTint(weatherScratch, tint.mistTint).multiplyScalar(1 - 0.75 * nightFactor), 0.45);
        rainColor
            .copy(clearFog)
            .lerp(setTint(weatherScratch, tint.rainTint).multiplyScalar(1 - 0.7 * nightFactor), 0.5);
        dustColor
            .copy(sandLight.value)
            .lerp(clearFog, 0.35)
            .multiplyScalar(1 - 0.6 * nightFactor);
        const wMist = mist,
            wRain = drizzle,
            wSand = sand * 1.3,
            wHeat = heat * 0.3;
        const total = wMist + wRain + wSand + wHeat;
        const hazeColor = weatherLook.hazeColor.value;
        if (total > 1e-5) {
            // THREE.Color has no addScaledVector: weighted sum via scaled copies (no allocation).
            hazeColor
                .setRGB(0, 0, 0)
                .add(weatherScratch.copy(mistColor).multiplyScalar(wMist / total))
                .add(weatherScratch.copy(rainColor).multiplyScalar(wRain / total))
                .add(weatherScratch.copy(dustColor).multiplyScalar(wSand / total))
                .add(
                    weatherScratch
                        .copy(clearFog)
                        .lerp(mistColor, 0.4)
                        .multiplyScalar(wHeat / total)
                );
        } else {
            hazeColor.copy(clearFog);
        }
        const haze = clamp01(
            mist * tint.haze.mist + drizzle * tint.haze.drizzle + sand * tint.haze.sandstorm + heat * tint.haze.heat
        );
        weatherLook.haze.value = haze;
        fogColor.lerp(hazeColor, haze * tint.fogPull);
        weatherLook.veil.value = clamp01(
            mist * tint.veil.mist + drizzle * tint.veil.drizzle + sand * tint.veil.sandstorm
        );
        const overcast = clamp01(
            mist * tint.overcast.mist + drizzle * tint.overcast.drizzle + sand * tint.overcast.sandstorm
        );
        sunlight.intensity *= 1 - overcast * 0.5;
        hemisphere.intensity *= 1 - overcast * 0.1;
        const front = clamp01(state.front);
        weatherLook.front.value = front;
        const frontColor = weatherLook.frontColor.value;
        if (fx.frontKind === 'sandstorm') frontColor.copy(dustColor).multiplyScalar(0.82);
        else frontColor.copy(rainColor).multiplyScalar(0.85);
        const veilTotal = haze + front;
        weatherLook.ridgeVeilColor.value.copy(hazeColor).lerp(frontColor, veilTotal > 0 ? front / veilTotal : 0);
        for (const [layer, veil] of weatherLook.ridgeVeil.entries()) {
            veil.value = clamp01(
                haze * required(tint.ridgeHaze[layer], 'ridgeHaze[layer]') +
                    front * required(tint.ridgeFront[layer], 'ridgeFront[layer]')
            );
        }
        weatherLook.heat.value = heat;
        const visibility = Number.isFinite(state.visibility) ? state.visibility : 1;
        view.fogScale = 1 + tint.fogBoost * (1 - visibility);
        // Relics (shared 'Relic brass') and the route lip glow through the haze.
        const beacon = Math.round(clamp01((1 - visibility) * 2.5 - 0.1) * 50) / 50;
        weatherLook.beacon.value = beacon;
        biome.setBeaconWeight(beacon, nightFactor);
        weatherColors.rain
            .copy(clearFog)
            .lerp(setTint(weatherScratch, tint.rainStreak).multiplyScalar(1 - 0.6 * nightFactor), 0.6);
        weatherColors.dust.copy(dustColor).multiplyScalar(1.1);
        weatherColors.haze.copy(hazeColor);
    }

    return { setWeather, resetWeather, applyWeather, weatherColors, weatherInput };
}

export type Weather = ReturnType<typeof createWeather>;
