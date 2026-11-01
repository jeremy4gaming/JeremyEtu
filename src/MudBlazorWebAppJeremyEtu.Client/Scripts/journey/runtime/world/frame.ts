// Per rendered frame: world animation (instances, thermals, scenery, pickups) and
// the environment's sky / weather / Voyage sequence drive.
import { animateScenery } from '../../Scenery.ts';
import { biomeKind } from '../../WorldSequence.ts';
import type { JourneyLevel, JourneyState } from '../State.ts';
import { cullChunkInstances } from './chunkInstances.ts';
import { THERMAL_DUST, animateThermals } from './features.ts';
import { featureMeshesOf, required } from './helpers.ts';
import { stormWeather, updateWeather, updateWeatherParticles } from './weather.ts';

// Per rendered frame, after the camera has moved.
export function animateWorld(state: JourneyState, delta: number) {
    cullChunkInstances(state);
    animateThermals(state);
    // V6 (CameraAgent, ISS-041): the camera keeps the dunes balloon in its sky band (not in photo mode).
    animateScenery(
        state.chunks.values(),
        state.environment?.shared.time.value ?? 0,
        state.photo?.active ? null : state.camera
    );
    for (const pickup of state.collectibles) {
        if (pickup.mesh.visible) pickup.mesh.rotation.y += delta * 1.8;
    }
}

// Voyage driving memory per environment: { sequence, index, time }. Keyed by the
// environment so a rebuilt scene (new environment) starts clean.
const driven = new WeakMap<
    object,
    { sequence: JourneyState['sequence']; index: number; time: string | null | undefined }
>();

// Contract R2b: per frame setTransition(next, blend); adoptLevel(level) once a
// segment is fully entered (index change, i.e. x >= B + 48); setTimeOverride(time)
// when the dominant chapter's time changes (null once back in Libre / Zen).
// Environment methods are optional (`?.`). No allocation per frame.
function driveSequence(state: JourneyState) {
    const environment = required(state.environment, 'environment'),
        sequence = state.sequence;
    let record = driven.get(environment);
    if (!sequence) {
        if (record && record.time !== null) {
            record.time = null;
            environment.setTimeOverride?.(null);
        }
        if (record) record.sequence = null;
        return;
    }
    const segment = sequence.segmentAt(state.x);
    if (!record) {
        record = { sequence: null, index: -1, time: undefined };
        driven.set(environment, record);
    }
    if (record.sequence !== sequence) {
        // First frame of this sequence: the scene was prepared for its current level.
        record.sequence = sequence;
        record.index = segment.index;
        record.time = undefined;
    }
    environment.setTransition?.(segment.next, segment.blend);
    if (segment.index !== record.index) {
        record.index = segment.index;
        environment.adoptLevel?.(segment.level);
        adoptFeatureLevel(state, segment.level);
    }
    const time = sequence.timeAt(state.x) ?? null;
    if (time !== record.time) {
        record.time = time;
        environment.setTimeOverride?.(time);
    }
}

// Level-lifetime feature tint that follows the current biome (thermal dust).
function adoptFeatureLevel(state: JourneyState, level: JourneyLevel) {
    const dust = featureMeshesOf(state)?.dust;
    if (dust) dust.set(THERMAL_DUST[biomeKind(level.id)] ?? 0xf6dcb4);
}

// Per rendered frame: sky/day-night/shader time, weather and ambient particles.
export function updateEnvironment(state: JourneyState, delta: number) {
    if (!state.environment) return;
    driveSequence(state);
    const fx = updateWeather(state);
    if (fx) stormWeather(state, fx);
    const environment = state.environment;
    environment.setWeather?.(state.weather, fx);
    environment.update(delta, state.x, state.camera);
    // Visibility thickens the fog (fogScale 1 in clear weather: the art density as is).
    const fog = state.scene?.fog;
    if (fog && 'density' in fog) fog.density = state.art.fogDensity * (environment.fogScale ?? 1);
    state.particles?.update(
        state.x,
        state.y,
        delta,
        state.speed,
        !state.grounded,
        environment.shared.nightFactor.value
    );
    updateWeatherParticles(state, delta, fx);
}
