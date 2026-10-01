// Route geometry queries (lower dune line and upper skyway) for the current run.
// Pure helpers over the shared runtime state; no three.js, DOM or audio.
// Voyage (R2b): when `state.sequence` is set (Sequence.js), terrain and path
// queries go through it; otherwise (Libre / Zen) they use `state.level` exactly as before.
// Flow V2: `state.level` is the run's seeded level once a run starts (the
// orchestrator's start(): Terrain.seededLevel), so the same queries read the
// generated terrain; the skyway follows the course (forks move per act).
import { terrainHeight as getTerrainHeight, terrainSlope as getTerrainSlope } from '../Terrain.js?v=19a53cf4';
import { skywayHeight } from '../WorldSequence.js?v=67ab31b6';

// The world source for pure queries that accept a level or a sequence
// (Terrain, WorldSequence skyway/landing/route, Features placement).
export function course(state) { return state.sequence ?? state.level; }
// The level of the act holding x (skyway arch, rewards, rails, moods).
export function levelAt(state, x) { return state.sequence ? state.sequence.levelAt(x) : state.level; }

export function terrainHeight(state, x) {
    return state.sequence ? state.sequence.terrainHeight(x) : getTerrainHeight(state.level, x);
}
export function terrainSlope(state, x) {
    return state.sequence ? state.sequence.terrainSlope(x) : getTerrainSlope(state.level, x);
}
export function pathHeight(state, x, route = state.route) {
    return route === 'skyway'
        ? (skywayHeight(course(state), x, terrainHeight(state, x)) ?? terrainHeight(state, x))
        : terrainHeight(state, x);
}
export function pathSlope(state, x) { return (pathHeight(state, x + .25) - pathHeight(state, x - .25)) * 2; }

// Single-argument callbacks for APIs that take `(x) => height` (scenery, landmarks,
// trail pool). Created once per state so the hot path never allocates closures.
export function bindTrack(state) {
    return {
        terrainHeight: x => terrainHeight(state, x),
        pathHeight: x => pathHeight(state, x)
    };
}
