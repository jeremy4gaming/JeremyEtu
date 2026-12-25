// How the weather is heard: the share of each bed of the ambience, and the mood of the score.
import { createWeatherState, type WeatherState } from '../../weather.ts';

type WeatherKind = WeatherState['kind'];
type Shares = Record<WeatherKind, number>;

const NEUTRAL = 0.5;
const MOODS: Readonly<Record<WeatherKind, Readonly<{ brightness: number; density: number }>>> = {
    clear: { brightness: NEUTRAL, density: NEUTRAL },
    breeze: { brightness: 0.56, density: NEUTRAL },
    mist: { brightness: 0.4, density: 0.28 },
    drizzle: { brightness: 0.44, density: 0.74 },
    sandstorm: { brightness: 0.12, density: 0.34 },
    heat: { brightness: 0.62, density: 0.38 },
};

/** In hundredths, so that a slow change does not slide the score on every call. */
const hundredths = (value: number) => Math.round(value * 100) / 100;

/** Without weather, before a run, the sky is clear. */
export function weatherMix(weather: WeatherState | null) {
    const { kind, next, blend, intensity, gust, front, visibility } = weather ?? createWeatherState();
    const shares: Shares = { clear: 0, breeze: 0, mist: 0, drizzle: 0, sandstorm: 0, heat: 0 };
    let brightness = NEUTRAL;
    let density = NEUTRAL;
    for (const [name, share] of [
        [kind, (1 - blend) * intensity],
        [next, blend * intensity],
    ] as const) {
        shares[name] += share;
        brightness += share * (MOODS[name].brightness - NEUTRAL);
        density += share * (MOODS[name].density - NEUTRAL);
    }
    return { ...shares, gust, front, visibility, brightness: hundredths(brightness), density: hundredths(density) };
}
