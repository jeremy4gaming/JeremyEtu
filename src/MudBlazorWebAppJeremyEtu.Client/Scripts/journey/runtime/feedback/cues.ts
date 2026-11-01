// Cues mécaniques : étincelles de grind, anneaux de cadence et de prise, ellipse de vol,
// anneau d'atterrissage (écrasement du rider) et anneau de collecte. Les visuels sont réutilisés.
import { BURST } from '../../Particles.ts';
import type { JourneyState } from '../State.ts';

// Grind sparks / stone dust (R2), now from the shared burst pool.
export function spawnSparks(state: JourneyState, count: number, spread: number, lift: number, direction: number = -1) {
    const pool = state.vfx?.pool;
    if (!pool) return;
    const footY = state.y - 0.45;
    for (let index = 0; index < count; index++) {
        // Deterministic fan: backwards and up, like chips off the stone.
        const fan = (index + 1) / (count + 1);
        pool.spawn(
            BURST.grindSpark,
            state.x - 0.25 + (fan - 0.5) * 0.3,
            footY + 0.02,
            0.75,
            direction * (1.4 + fan * spread),
            lift * (0.6 + Math.sin(fan * 9.1) * 0.3 + 0.4),
            0.7 + fan * 0.3
        );
    }
}

// kind: 'start' (latch burst) | 'joint' (each singing joint).
export function grindFeedback(state: JourneyState, kind: 'start' | 'joint') {
    if (kind === 'start') {
        spawnSparks(state, 8, 3.2, 2.6);
        if (state.rider) state.rider.scale.set(1.44, 1.2, 1.35);
    } else {
        spawnSparks(state, 3, 2.2, 1.8);
    }
}

// Cadence: the landing ring, pale gold and wide, plus a spark fan.
export function cadenceFeedback(state: JourneyState) {
    const pulse = state.landingPulse;
    if (pulse) {
        pulse.position.set(state.x, state.y - 0.4, 0.2);
        pulse.visible = true;
        pulse.material.color.setHex(0xfff0cc);
        pulse.scale.setScalar(0.45);
        pulse.material.opacity = 0.62;
        state.pulseGrowth = 3.1;
        state.pulseFade = 1.9;
        state.pulseEllipse = true;
    }
    spawnSparks(state, 10, 3.8, 3.4);
}

// Grab: the small pickup ring at the board (the pose is the main feedback).
export function grabFeedback(state: JourneyState) {
    if (state.landingPulse?.visible || !state.pickupConfirmation) return;
    state.pickupConfirmation.position.set(state.x, state.y - 0.35, 1.1);
    state.pickupConfirmation.scale.setScalar(0.8);
    state.pickupConfirmation.material.opacity = 0.4;
    state.pickupConfirmation.visible = true;
    state.pickupTime = 0.16;
}

// Wing opening: a soft, pale ellipse around the rider.
export function glideFeedback(state: JourneyState) {
    const pulse = state.landingPulse;
    if (!pulse) return;
    pulse.position.set(state.x, state.y, 0.2);
    pulse.visible = true;
    pulse.material.color.setHex(0xf4f0e2);
    pulse.scale.setScalar(0.7);
    pulse.material.opacity = 0.34;
    state.pulseGrowth = 2.2;
    state.pulseFade = 1.4;
    state.pulseEllipse = true;
}

// Called only on a resolved airborne -> grounded landing, never during ground following.
// The single ring and the rider's existing scale are reused; updateRider eases the pose back.
export function landingFeedback(
    state: JourneyState,
    kind: 'clean' | 'difficult' | 'wipeout' | 'ordinary',
    ground: number
) {
    // A resolved landing takes visual precedence even if a pickup was collected earlier in this frame.
    if (state.pickupConfirmation) state.pickupConfirmation.visible = false;
    state.pickupTime = 0;
    const pulse = state.landingPulse;
    if (!pulse) return;
    pulse.position.set(state.x, ground - 0.4, 0.2);
    pulse.visible = true;
    if (kind === 'clean') {
        pulse.material.color.setHex(0xffe6b6);
        pulse.scale.setScalar(0.5);
        pulse.material.opacity = 0.68;
        state.pulseGrowth = 2.7;
        state.pulseFade = 2.2;
        state.pulseEllipse = true;
        state.rider?.scale.set(1.46, 1.19, 1.35);
    } else if (kind === 'difficult') {
        pulse.material.color.setHex(0xc99478);
        pulse.scale.setScalar(0.34);
        pulse.material.opacity = 0.42;
        state.pulseGrowth = 1.1;
        state.pulseFade = 2.8;
        state.pulseEllipse = false;
        state.rider?.scale.set(1.54, 1.08, 1.35);
    } else if (kind === 'wipeout') {
        // Wider, slower, muted ring; the tumble itself lives in updateRider.
        pulse.material.color.setHex(0xa77c6c);
        pulse.scale.setScalar(0.4);
        pulse.material.opacity = 0.5;
        state.pulseGrowth = 1.9;
        state.pulseFade = 1.6;
        state.pulseEllipse = true;
    } else {
        if (state.level) pulse.material.color.set(state.level.accentColor);
        pulse.scale.setScalar(0.32);
        pulse.material.opacity = 0.32;
        state.pulseGrowth = 1.3;
        state.pulseFade = 2.8;
        state.pulseEllipse = false;
        state.rider?.scale.set(1.38, 1.28, 1.35);
    }
}

// Shows the pickup ring unless a landing ring is live (the landing wins).
export function pickupFeedback(state: JourneyState, pickup: { x: number; y: number }) {
    if (!state.landingPulse?.visible && state.pickupConfirmation) {
        state.pickupConfirmation.position.set(pickup.x, pickup.y, -1.1);
        state.pickupConfirmation.scale.setScalar(1);
        state.pickupConfirmation.material.opacity = 0.58;
        state.pickupConfirmation.visible = true;
        state.pickupTime = 0.16;
    }
}
