// A pure weather model: turns `state.weather` into a weight for each layer, without Web Audio.
import type { WeatherInput, WeatherMix, WeatherMoodKind } from './types.ts';

const WEATHER_MOODS: Readonly<Record<WeatherMoodKind, readonly [number, number]>> = Object.freeze({
    // [brightness, density] at full intensity; clear is the neutral 0.5/0.5.
    breeze: [0.56, 0.5],
    mist: [0.4, 0.28],
    drizzle: [0.44, 0.74],
    sandstorm: [0.12, 0.34],
    heat: [0.62, 0.38],
});

export function createWeatherMix(): WeatherMix {
    return {
        breeze: 0,
        mist: 0,
        drizzle: 0,
        sandstorm: 0,
        heat: 0,
        gust: 0,
        front: 0,
        visibility: 1,
        brightness: 0.5,
        density: 0.5,
    };
}

export const unit = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;

function addWeather(out: WeatherMix, kind: unknown, weight: number) {
    if (weight > 0 && typeof kind === 'string' && Object.hasOwn(WEATHER_MOODS, kind))
        out[kind as WeatherMoodKind] += weight;
}

// Pure: turns `state.weather` (may be null or partial) into per-layer weights
// crossfaded by `blend` and scaled by intensity, plus the score mood (rounded
// to 0.01 so setMood only acts on real changes). Writes into `out`, no
// allocation.
export function weatherMix(weather: WeatherInput | null | undefined, out: WeatherMix = createWeatherMix()) {
    out.breeze = out.mist = out.drizzle = out.sandstorm = out.heat = out.gust = out.front = 0;
    out.visibility = 1;
    out.brightness = out.density = 0.5;
    if (!weather || typeof weather !== 'object') return out;
    const intensity = unit(weather.intensity, 1);
    const blend = weather.next && weather.next !== weather.kind ? unit(weather.blend, 0) : 0;
    addWeather(out, weather.kind, (1 - blend) * intensity);
    addWeather(out, weather.next, blend * intensity);
    out.gust = unit(weather.gust, 0);
    out.front = unit(weather.front, 0);
    out.visibility = unit(weather.visibility, 1);
    let brightness = 0.5;
    let density = 0.5;
    for (const kind in WEATHER_MOODS) {
        const moodKind = kind as WeatherMoodKind;
        const weight = out[moodKind];
        if (weight > 0) {
            brightness += weight * (WEATHER_MOODS[moodKind][0] - 0.5);
            density += weight * (WEATHER_MOODS[moodKind][1] - 0.5);
        }
    }
    out.brightness = Math.round(unit(brightness, 0.5) * 100) / 100;
    out.density = Math.round(unit(density, 0.5) * 100) / 100;
    return out;
}
