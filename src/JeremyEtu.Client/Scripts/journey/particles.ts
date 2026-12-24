// Journey particles, split by effect under particles/ (dust, trail, weather, bursts, Flow ribbon).
// This file keeps the historical entry point: callers import from here.
export { createParticles } from './particles/dust.ts';
export { createTrailPool } from './particles/trail.ts';
export { createWeatherParticles } from './particles/weather.ts';
export { BURST, createBurstPool } from './particles/bursts.ts';
export { createFlowRibbon } from './particles/ribbon.ts';
