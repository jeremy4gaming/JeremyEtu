// Player-facing feedback: notices (announce priority queue), landing ring,
// pickup confirmation ring, speed streaks, the R2 mechanic cues (grind
// sparks, cadence ring, grab and wing cues) and the Voyage memory relics. Visual
// objects are created once per level and reused; per-frame updates allocate nothing.
// R3 gust cue: a weather gust rising on sand kicks a small puff from the burst
// pool, blown back (headwind) or forward (tailwind); off in Zen.
// Horizons 3.0 V4 (VfxAgent), all under state.vfx:
//  - burst pool (Particles.createBurstPool, 1 draw while alive): grind sparks
//    (formerly their own InstancedMesh), gust puffs, perfect-launch spark + dust
//    at the crest, down-face landing speed lines, « AU RAS ! » edge flash (white
//    core + chromatic fringes, full tier and normal motion only), wipeout / rock
//    debris, Flow burst ring, chasm dust falling from both lips, storm sand lifts;
//  - Flow ribbon + aura (Particles.createFlowRibbon, 1 draw while Flow shows):
//    warm colour, longer and brighter per Flow level; trail flecks warm up;
//    speed streaks denser; eased out on flow:end;
//  - speed streaks: one InstancedMesh of the WindStreak asset (was 12 clones,
//    up to 12 draws) — 1 draw, up to 12 (18 in Flow) instances by tier;
//  - storm front (StormFx.js): layered wall behind the rider, forward dust,
//    edge vignette, last-chance pulse, catch engulf (Render.js waits on
//    state.stormHold before endRun('storm')).
// Events come from the gameplay bus (state.events), subscribed once per level
// scene; polled edges (perfect launch, landing boost) are read after step().
// Effects tier (RenderQuality → VfxRules.vfxTier) lowers live counts; reduced
// motion halves streaks, drops chromatic flashes and swaps the engulf sweep and
// storm pulse for plain fades.
// Les morceaux sont dans ./feedback/ (setup, cues, bursts, flow, notices, memories).
import { updateStormFx } from './StormFx.ts';
import { prefersReducedMotion } from './Settings.ts';
import { BURST } from '../Particles.ts';
import { vfxTier } from '../VfxRules.ts';
import type { JourneyState } from './State.ts';
import type { FeedbackVfx } from './feedback/types.ts';
import { resetVfx } from './feedback/setup.ts';
import { boostLines, chasmDust, crestSpark } from './feedback/bursts.ts';
import { spawnSparks } from './feedback/cues.ts';
import { updateFlowFx, updateSpeedStreaks } from './feedback/flow.ts';
import { updateMemoryRelics } from './feedback/memories.ts';

export type { RingMesh, SpeedStreaks, LaunchInfo, FeedbackVfx, MemoryRelicPool } from './feedback/types.ts';
export { createFeedback } from './feedback/setup.ts';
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

// Pas de bouffée de rafale en Zen, dans les menus ou le mode photo, ni quand le rider n'est pas sur le sable.
function gustSuppressed(state: JourneyState) {
    return (
        state.mode === 'zen' ||
        !state.playing ||
        state.finished ||
        state.userPaused ||
        !!state.photo?.active ||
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
    vfx.tier = vfxTier(state.performance?.tier);
    vfx.motion = prefersReducedMotion(state.settings);
    vfx.pool.setLimit(vfx.tier.burst);
    // A restart without run:start (x jumped back): drop the old run's effects.
    if (state.x < vfx.lastX - 8) resetVfx(state);
    vfx.lastX = state.x;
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
    if (launch && launch.t !== vfx.lastLaunchT) {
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
