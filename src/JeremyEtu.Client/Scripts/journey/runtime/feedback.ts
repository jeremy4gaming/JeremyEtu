// What the player sees of what just happened: notices, rings, sparks, streaks, and the memories of Voyage. The objects
// are made once per level and reused, a frame allocates nothing. Under state.vfx:
//   - one pool for all the bursts (sparks, dust, landing lines, flash of a near miss), so one draw call;
//   - the ribbon and the aura of Flow, warmer and longer at each level;
//   - the speed streaks, one InstancedMesh;
//   - the front of the storm (storm-fx.ts).
// Events come from state.events, subscribed once per level. What a step only holds for a moment (perfect launch, landing
// boost) is read after step(). A lower effects tier draws fewer of them; reduced motion drops the flashes, and turns the
// sweeps into fades. The parts are in ./feedback/.
import { updateStormFx } from './storm-fx.ts';
import { prefersReducedMotion } from './settings.ts';
import { BURST } from '../particles.ts';
import { vfxTier } from '../vfx-rules.ts';
import type { JourneyState } from './state.ts';
import type { FeedbackVfx } from './feedback/types.ts';
import { boostLines, chasmDust, crestSpark } from './feedback/bursts.ts';
import { spawnSparks } from './feedback/cues.ts';
import { updateFlowFx, updateSpeedStreaks } from './feedback/flow.ts';
import { updateMemoryRelics } from './feedback/memories.ts';

export type { FeedbackVfx, MemoryRelicPool } from './feedback/types.ts';
export { createFeedback, resetVfx } from './feedback/setup.ts';
export {
    grindFeedback,
    cadenceFeedback,
    grabFeedback,
    glideFeedback,
    landingFeedback,
    pickupFeedback,
} from './feedback/cues.ts';
export { announce, noticeFree } from './feedback/notices.ts';

// Gust edges: fire above GUST_ON, re-arm below GUST_OFF (hysteresis, no flicker).
const GUST_ON = 0.55,
    GUST_OFF = 0.25;

// true when a gust dust puff should fire this frame (pure edge logic, state.gustCue).
function gustCueEdge(state: JourneyState) {
    const weather = state.weather;
    const gust = weather && weather.gust > 0 ? weather.gust : 0;
    if (state.gustCue && gust < GUST_OFF) state.gustCue = 0;
    if (state.gustCue || gust < GUST_ON || gustSuppressed(state)) return false;
    state.gustCue = 1;
    return true;
}

// No gust puff in Zen, in the menus, in photo mode, or when the rider is not on the sand.
function gustSuppressed(state: JourneyState) {
    return (
        state.mode === 'zen' ||
        !state.playing ||
        state.finished ||
        state.userPaused ||
        !!state.photo ||
        !state.grounded ||
        !!state.rail ||
        state.wipeout > 0
    );
}

// Per rendered frame (after the camera has moved).
export function updateFeedback(state: JourneyState, delta: number, timestamp: number) {
    const vfx = state.vfx;
    const dt = state.paused ? 0 : delta;
    if (vfx) updateVfx(state, vfx, delta, dt, timestamp);
    if (state.story) updateMemoryRelics(state, delta, timestamp);
    updateLandingPulse(state, delta);
    updatePickupRing(state, delta);
}

function updateVfx(state: JourneyState, vfx: FeedbackVfx, delta: number, dt: number, timestamp: number) {
    vfx.tier = vfxTier(state.effects.tier);
    vfx.motion = prefersReducedMotion(state.settings);
    vfx.pool.setLimit(vfx.tier.burst);
    if (gustCueEdge(state)) spawnSparks(state, 5, 2.4, 1.1, state.weather && state.weather.headwind < 0 ? 1 : -1);
    polledEdges(state, vfx);
    if (state.level && state.playing) chasmDust(state, dt);
    updateFlowFx(state, dt);
    updateStormFx(state, vfx.storm, delta, timestamp, vfx.tier, vfx.motion, vfx.pool, BURST.lift);
    vfx.pool.update(dt, Math.round(state.x), Math.round(state.y));
    updateSpeedStreaks(state, timestamp);
}

// Polled edges (read after step(), whose values they need).
function polledEdges(state: JourneyState, vfx: FeedbackVfx) {
    const launch = state.lastLaunch;
    if (launch.t !== vfx.lastLaunchT) {
        vfx.lastLaunchT = launch.t;
        if (launch.perfect && launch.t >= 0 && state.playing) crestSpark(state, launch);
    }
    if (vfx.landingPending) {
        vfx.landingPending = false;
        if (state.lastLandingBoost >= 0.5 && state.playing) boostLines(state, state.lastLandingBoost);
    }
}

function updateLandingPulse(state: JourneyState, delta: number) {
    const pulse = state.landingPulse;
    if (!pulse?.visible) return;
    const growth = delta * state.pulseGrowth;
    pulse.scale.x += growth * (state.pulseEllipse ? 1.55 : 1);
    pulse.scale.y += growth;
    pulse.material.opacity = Math.max(0, pulse.material.opacity - delta * state.pulseFade);
    if (pulse.material.opacity <= 0.001) pulse.visible = false;
}

function updatePickupRing(state: JourneyState, delta: number) {
    const ring = state.pickupConfirmation;
    if (!ring?.visible) return;
    state.pickupTime = Math.max(0, state.pickupTime - delta);
    ring.visible = state.pickupTime > 0;
    ring.material.opacity = (0.58 * state.pickupTime) / 0.16;
    ring.scale.setScalar(1 + (1 - state.pickupTime / 0.16) * 0.45);
}
