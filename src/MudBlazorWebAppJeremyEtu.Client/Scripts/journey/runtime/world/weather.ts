// Weather of the living world: state.weather (sampled from the seeded schedule),
// the storm's sand thickening, and the weather particles' per-frame update.
import * as THREE from 'three/webgpu';
import { createWeatherFx, createWeatherSchedule, createWeatherState } from '../../Weather.ts';
import type { WeatherFx } from '../../Weather.ts';
import { EFFECT_TIERS, applyVisibilityFloor } from '../../RenderQuality.ts';
import type { JourneyState } from '../State.ts';
import { course, terrainHeight } from '../Track.ts';
import { required, weatherParticlesOf } from './helpers.ts';

function effects(state: JourneyState) {
    return state.performance?.tier ?? EFFECT_TIERS.full;
}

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

// Writes state.weather (contract R3: one reused object, written once per frame)
// for Libre / Zen (the level) and Voyage (the sequence). Returns the renderer
// strengths (Weather.createWeatherFx) or null without a course.
export function updateWeather(state: JourneyState) {
    const source = course(state);
    if (!source) return null;
    const seed = (state.runSeed ?? 0) >>> 0;
    let run = weatherRuns.get(state);
    if (!run || run.seed !== seed || run.source !== source) {
        run = { seed, source, schedule: createWeatherSchedule(seed, source), fx: run?.fx ?? createWeatherFx() };
        weatherRuns.set(state, run);
    }
    if (!state.weather) state.weather = createWeatherState();
    run.schedule.sample(state.x, state.weather, run.fx);
    // Reduced effects: visibility >= 0.5 (living-world § 2 "0.5 on mobile"). Only
    // renderer / ambience read it (fog, haze, wildlife, audio), never gameplay;
    // `thin` follows so dense visuals lighten like at the fork floor.
    applyVisibilityFloor(state.weather, run.fx, effects(state).visibilityFloor);
    return run.fx;
}

// Horizons 3.0 Flow V3 (Libre storm): the sand thickens as the front closes in.
// Renderer strengths only (fx); state.weather (headwind, gameplay) is untouched.
// V4: ramps in from danger 0.55 only (eased), so the whole-screen weather sand
// does not compete with the storm's own edge vignette and forward streaks at the
// first warning (was linear from danger 0: ~0.3 sand 60 u away); same 0.65 peak.
const STORM_SAND = 0.65,
    STORM_SAND_FROM = 0.55;

export function stormWeather(state: JourneyState, fx: WeatherFx) {
    const storm = state.storm;
    if (!storm?.enabled || !state.playing) return;
    const t = Math.max(0, Math.min(1, (storm.danger - STORM_SAND_FROM) / (1 - STORM_SAND_FROM)));
    const sand = t * t * (3 - 2 * t) * STORM_SAND;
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
    const particles = weatherParticlesOf(state),
        camera = state.camera;
    if (!particles || !camera) return;
    const frame = weatherFrame;
    const zoom = camera.zoom || 1;
    frame.camX = camera.position.x;
    frame.camY = camera.position.y;
    frame.viewW = camera.isOrthographicCamera ? (camera.right - camera.left) / zoom : 32;
    frame.viewH = camera.isOrthographicCamera ? (camera.top - camera.bottom) / zoom : 18;
    frame.delta = delta;
    frame.ground = state.level ? terrainHeight(state, frame.camX) : frame.camY - 4;
    frame.weather = state.weather;
    frame.fx = fx;
    frame.colors = required(state.environment, 'environment').weatherColors;
    const tier = effects(state);
    particles.setLimits?.(tier.streaks, tier.banks);
    particles.update(frame);
}
