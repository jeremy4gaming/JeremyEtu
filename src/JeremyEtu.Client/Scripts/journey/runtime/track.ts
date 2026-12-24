// The ground and the deck under the rider. In Voyage the questions go to the sequence, otherwise to the level, which is a
// seeded one as soon as a run starts. Pure: no three.js, DOM nor audio.
import type { TrackRoute } from '../run-mode.ts';
import type { BoundTrack, JourneyState } from './state.ts';
import { terrainHeight as getTerrainHeight, terrainSlope as getTerrainSlope } from '../terrain.ts';
import { skywayHeight } from '../world-sequence.ts';

// The world source for pure queries that accept a level or a sequence
// (Terrain, WorldSequence skyway/landing/route, Features placement).
export function course(state: JourneyState) {
    return state.sequence ?? state.level;
}
// The level of the act holding x (skyway arch, rewards, rails, moods).
export function levelAt(state: JourneyState, x: number) {
    return state.sequence ? state.sequence.levelAt(x) : state.level;
}

export function terrainHeight(state: JourneyState, x: number): number {
    return state.sequence ? state.sequence.terrainHeight(x) : getTerrainHeight(state.level, x);
}
export function terrainSlope(state: JourneyState, x: number): number {
    return state.sequence ? state.sequence.terrainSlope(x) : getTerrainSlope(state.level, x);
}
export function pathHeight(state: JourneyState, x: number, route: TrackRoute = state.route): number {
    return route === 'skyway'
        ? (skywayHeight(course(state), x, terrainHeight(state, x)) ?? terrainHeight(state, x))
        : terrainHeight(state, x);
}
export function pathSlope(state: JourneyState, x: number): number {
    return (pathHeight(state, x + 0.25) - pathHeight(state, x - 0.25)) * 2;
}

// Single-argument callbacks for APIs that take `(x) => height` (scenery, landmarks,
// trail pool). Created once per state so the hot path never allocates closures.
export function bindTrack(state: JourneyState): BoundTrack {
    return {
        terrainHeight: (x) => terrainHeight(state, x),
        pathHeight: (x) => pathHeight(state, x),
    };
}
