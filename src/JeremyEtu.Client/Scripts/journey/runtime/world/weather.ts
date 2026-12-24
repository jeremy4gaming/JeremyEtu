// Weather of the living world: state.weather (sampled from the seeded schedule),
// the storm's sand thickening, and the weather particles' per-frame update.
import * as THREE from 'three/webgpu';
import { required } from '../../../shared/required.ts';
import { createWeatherFx, createWeatherSchedule, createWeatherState } from '../../weather.ts';
import type { WeatherFx } from '../../weather.ts';
import { applyVisibilityFloor } from '../../effects-tier.ts';
import type { JourneyState } from '../state.ts';
import { course, terrainHeight } from '../track.ts';
import { smoothstep } from '../../../shared/math.ts';

// Weather schedule per state, rebuilt when the run seed or the course changes.
const weatherRuns = new WeakMap<
    JourneyState,
    {
        seed: number;
        source: ReturnType<typeof course>;
        schedule: ReturnType<typeof createWeatherSchedule>;
        fx: WeatherFx;
    }
>();

// Writes state.weather (one reused object, written once per frame)
// for Libre / Zen (the level) and Voyage (the sequence). Returns the renderer
// strengths (createWeatherFx of weather.ts) or null without a course.
export function updateWeather(state: JourneyState) {
    const source = course(state);
    if (!source) return null;
    const seed = state.runSeed >>> 0;
    let run = weatherRuns.get(state);
    if (!run || run.seed !== seed || run.source !== source) {
        run = { seed, source, schedule: createWeatherSchedule(seed, source), fx: run?.fx ?? createWeatherFx() };
        weatherRuns.set(state, run);
    }
    if (!state.weather) state.weather = createWeatherState();
    run.schedule.sample(state.x, state.weather, run.fx);
    // Reduced effects: visibility >= 0.5 (0.5 on a phone). Only
    // renderer / ambience read it (fog, haze, wildlife, audio), never gameplay;
    // `thin` follows so dense visuals lighten like at the fork floor.
    applyVisibilityFloor(state.weather, run.fx, state.effects.tier.visibilityFloor);
    return run.fx;
}

// In Libre, the sand in the air thickens as the storm closes in. It is for the eyes only: the wind of state.weather stays
// the same. It starts late, so as not to compete with the vignette and the streaks of the storm at its first warning.
const STORM_SAND = 0.65,
    STORM_SAND_FROM = 0.55;

export function stormWeather(state: JourneyState, fx: WeatherFx) {
    const storm = state.storm;
    if (!storm.enabled || !state.playing) return;
    const sand = smoothstep(storm.danger, STORM_SAND_FROM, 1) * STORM_SAND;
    if (!(sand > fx.sandstorm)) return;
    fx.sandstorm = sand;
    fx.dusty = Math.max(fx.dusty, storm.danger);
    fx.clear = Math.max(0, 1 - fx.breeze - fx.mist - fx.drizzle - fx.sandstorm - fx.heat);
}

// Reused frame for the weather particles (no allocation per frame).
const weatherFrame: {
    camX: number;
    camY: number;
    viewW: number;
    viewH: number;
    delta: number;
    ground: number;
    weather: JourneyState['weather'];
    fx: WeatherFx | null;
    colors: NonNullable<JourneyState['environment']>['weatherColors'];
} = {
    camX: 0,
    camY: 0,
    viewW: 32,
    viewH: 18,
    delta: 0,
    ground: 0,
    weather: null,
    fx: null,
    colors: { rain: new THREE.Color(), dust: new THREE.Color(), haze: new THREE.Color() },
};

export function updateWeatherParticles(state: JourneyState, delta: number, fx: WeatherFx | null) {
    const particles = state.weatherParticles,
        camera = state.camera;
    if (!particles || !camera) return;
    const frame = weatherFrame;
    const zoom = camera.zoom;
    frame.camX = camera.position.x;
    frame.camY = camera.position.y;
    frame.viewW = (camera.right - camera.left) / zoom;
    frame.viewH = (camera.top - camera.bottom) / zoom;
    frame.delta = delta;
    frame.ground = state.level ? terrainHeight(state, frame.camX) : frame.camY - 4;
    frame.weather = state.weather;
    frame.fx = fx;
    frame.colors = required(state.environment, 'environment').weatherColors;
    const { tier } = state.effects;
    particles.setLimits(tier.streaks, tier.banks);
    particles.update(frame);
}
