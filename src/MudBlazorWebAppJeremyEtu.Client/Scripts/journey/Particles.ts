// Journey particles, split by effect under particles/ (dust, trail, weather, bursts, Flow ribbon).
// This file keeps the historical entry point: callers import from here.
export type { BurstPreset, RgbColor, ThreeLib, WeatherFrame, WeatherFx, WeatherSample } from './particles/types.ts';
export { DUST_COUNT, createParticles } from './particles/dust.ts';
export { TRAIL, createTrailPool } from './particles/trail.ts';
export { createWeatherParticles, scrollPhase, weatherCount } from './particles/weather.ts';
export { BURST, createBurstPool } from './particles/bursts.ts';
export { RIBBON, createFlowRibbon } from './particles/ribbon.ts';
