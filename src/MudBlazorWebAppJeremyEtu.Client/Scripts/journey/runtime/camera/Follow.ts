import * as THREE from 'three/webgpu';
import { required } from '../../../shared/required.ts';
import { ACT_LENGTH } from '../../WorldSequence.ts';
import { stormDanger } from '../../VfxRules.ts';
import { prefersReducedMotion } from '../Settings.ts';
import { course } from '../Track.ts';
import {
    AIR_GROUND,
    AIR_GROUND_HARD,
    AIR_TOP,
    AIR_TOP_HARD,
    CAUGHT_MENU_RATE,
    FLOW_RATE,
    FLOW_ZOOM,
    FOLLOW_RATE,
    KICK_SPEED,
    LANDING_GUARD,
    MENU_RATE,
    PUNCH_DECAY,
    RESPAWN_SECONDS,
    SHAKE_AMP,
    SHAKE_RATE,
    SPEED_FILTER,
    STORM_FRAME,
    STORM_FRAME_PORTRAIT,
    STORM_PUNCH,
    TELEPORT_MIN,
    VIEW_OVERSHOOT,
} from './Tuning.ts';
import { cameraOf, frameState, stageOf } from './Frame.ts';
import { profileFor, viewBounds } from './Layout.ts';
import {
    airFraming,
    airViewCap,
    airViewHeight,
    filterSpeed,
    forkLook,
    kickSeverity,
    leadFraction,
    lookAheadViewHeight,
    shakeOffset,
    smootherstep,
    stepKick,
    stepViewHeight,
    vistaLift,
} from './Framing.ts';
import { applyViewHeight, cameraYFor, clampCameraY, updateRiderScreen } from './Pose.ts';
import { lowestGround, predictLanding } from './Landing.ts';
import { updateHazardCue } from './Hazards.ts';
import { cameraMode, frameMenu, holdForStorm } from './Menu.ts';
import { framePhoto } from './Photo.ts';
import type { CameraFrame, CameraState, CourseSource, FrameProfile, StormFrame, Vec2 } from './Types.ts';

type FollowCtx = {
    state: CameraState;
    frame: CameraFrame;
    camera: ReturnType<typeof cameraOf>;
    source: CourseSource;
    band: readonly number[];
    step: number;
    running: boolean;
    still: boolean;
    airborne: boolean;
    teleported: boolean;
    width: number;
    lag: number;
    yLead: number;
    targetX: number;
    targetY: number;
};

// Par image : prédiction du sol et besoin de vue en plein saut (sans allocation).
const airNeed = { ground: Infinity, need: 0 };
const pose: Vec2 = { x: 0, y: 0 };

function stormFrameFor(layout: string): StormFrame {
    return layout === 'portrait' ? STORM_FRAME_PORTRAIT : STORM_FRAME;
}

export function followRider(state: CameraState, delta: number, simulationTime: number) {
    const profile = profileFor(state);
    const frame = frameState(state);
    const mode = cameraMode(state);
    frame.mode = mode;
    if (mode === 'photo') {
        framePhoto(state, delta);
        return;
    }
    const still = prefersReducedMotion(state.settings);
    if (!state.storm?.caught) frame.caughtTime = 0;
    if (mode !== 'follow') {
        if (holdForStorm(state, frame, delta, still)) return;
        frameMenu(state, frame, mode, delta, frame.caughtTime > 0 ? CAUGHT_MENU_RATE : MENU_RATE);
        return;
    }
    followPlay(state, frame, profile, Math.max(delta, simulationTime), still);
}

function followPlay(state: CameraState, frame: CameraFrame, profile: FrameProfile, step: number, still: boolean) {
    const camera = cameraOf(state);
    const running = state.playing && !state.paused;
    const source = course(state);
    const frustumHeight = camera.top - camera.bottom;
    const aspect = (camera.right - camera.left) / Math.max(frustumHeight, 1e-6);
    const bounds = viewBounds(frame.layout, frustumHeight, stageOf(state).clientHeight, frame.bounds);
    if (!(frame.viewHeight > 0)) frame.viewHeight = frustumHeight / (camera.zoom || 1);
    frame.time += step;
    const teleported = followTiming(state, frame, running, step);
    updateLook(state, frame, source, running, step);
    const lookSpeed = running ? filterSpeed(frame, state.speed, step) : frame.speedHold + SPEED_FILTER.hysteresis;
    const airborne = !state.grounded && !state.rail;

    const stormFrame = stormFrameFor(frame.layout);
    updateBlends(state, frame, running, step, still);

    // --- rider x fraction: speed lean, fork look, storm back-off.
    const lookFraction = leadFraction(profile, frame, lookSpeed, aspect, bounds.max);
    const currentWidth = frame.viewHeight * aspect;
    const fraction = stormBackOff(state, frame, profile, lookFraction, currentWidth);

    // --- view height: look-ahead need, big-air need, Flow / storm feel.
    let target = THREE.MathUtils.clamp(lookAheadViewHeight(lookSpeed, lookFraction, aspect), bounds.base, bounds.max);
    const rightEdge = state.x + (1 - fraction) * currentWidth;
    target = airTarget(state, frame, airborne && !!source, rightEdge, target);
    target *= (1 + FLOW_ZOOM * frame.flow) * (1 + stormFrame.zoom * frame.storm) * (1 + frame.punch);
    // Flow / storm / punch stop at max × VIEW_OVERSHOOT; only the big-air need may
    // go past it, up to airViewCap (identical to V4 whenever airNeed ≤ that).
    target = Math.max(Math.min(target, bounds.max * VIEW_OVERSHOOT), airNeed.need);
    frame.targetHeight = target;
    // Reduced motion keeps the (slow) zoom: it is what shows the route ahead.
    applyViewHeight(state, frame, stepViewHeight(frame.viewHeight, target, step, airborne));
    const width = frame.viewHeight * aspect;

    // --- targets. Every layout compensates the follow lag (x always, y on the
    // way down so the landing zone never trails above the frame).
    const lag = running ? state.speed / FOLLOW_RATE : 0;
    const yLead = airborne && running && state.vy < 0 ? state.vy / FOLLOW_RATE : 0;
    const f: FollowCtx = {
        state,
        frame,
        camera,
        source,
        band: profile.band,
        step,
        running,
        still,
        airborne,
        teleported,
        width,
        lag,
        yLead,
        targetX: state.x + (0.5 - fraction) * width + lag,
        targetY: followTargetY(state, profile, airborne, yLead),
    };
    const next = followPose(f);
    placeCamera(f, next.x, next.y);
}

// Teleports (a chasm fall: pit floor → far lip + 2; any other horizontal
// reposition) ease instead of cutting. Vertical snaps (rail latches, deck
// landings) are ordinary follow moves.
function followTiming(state: CameraState, frame: CameraFrame, running: boolean, step: number) {
    const falls = state.chasmFalls ?? 0;
    const teleported =
        running &&
        Number.isFinite(frame.lastX) &&
        (falls !== frame.falls || Math.abs(state.x - frame.lastX) > TELEPORT_MIN + Math.abs(state.speed) * step * 1.5);
    frame.lastX = state.x;
    frame.falls = falls;
    return teleported;
}

// Fork look-ahead eases in/out (≈0.5 s) instead of snapping.
function updateLook(state: CameraState, frame: CameraFrame, source: CourseSource, running: boolean, step: number) {
    const lookTarget = running ? forkLook(state.x, source) : 0;
    frame.look = THREE.MathUtils.lerp(frame.look, lookTarget, 1 - Math.exp(-2 * step));
}

// --- storm / Flow blends (Libre storm only while running; the grace period,
// storm.active false, reads as danger 0: VfxRules.stormDanger).
function updateStormBlend(
    state: CameraState,
    frame: CameraFrame,
    running: boolean,
    step: number,
    stormFrame: StormFrame
) {
    const storm = state.storm;
    const stormOn = running && !!storm?.enabled && !storm.caught && storm.active !== false;
    const stormTarget = stormOn ? THREE.MathUtils.smoothstep(stormDanger(storm), stormFrame.from, stormFrame.to) : 0;
    // V6: the framing holds through the engulf (caught, still running ≤ 0.8 s):
    // the rider no longer drifts back left while the sand sweeps in.
    if (!(running && storm?.enabled && storm.caught))
        frame.storm += (stormTarget - frame.storm) * (1 - Math.exp(-stormFrame.rate * step));
    return stormOn && !!storm.lastChance;
}

function updateBlends(state: CameraState, frame: CameraFrame, running: boolean, step: number, still: boolean) {
    const lastChance = updateStormBlend(state, frame, running, step, stormFrameFor(frame.layout));
    if (lastChance && !frame.lastChance && !still) frame.punch = STORM_PUNCH;
    frame.lastChance = lastChance;
    frame.punch = still ? 0 : frame.punch * Math.exp(-PUNCH_DECAY * step);
    frame.shake += ((lastChance && !still ? 1 : 0) - frame.shake) * (1 - Math.exp(-SHAKE_RATE * step));
    frame.flow += ((running && state.flow?.active ? 1 : 0) - frame.flow) * (1 - Math.exp(-FLOW_RATE * step));
}

function stormBackOff(
    state: CameraState,
    frame: CameraFrame,
    profile: FrameProfile,
    fraction: number,
    currentWidth: number
) {
    const storm = state.storm;
    if (!(frame.storm > 0 && storm)) return fraction;
    const stormFrame = stormFrameFor(frame.layout);
    const needed = (Math.max(0, state.x - storm.x) + stormFrame.margin) / currentWidth;
    return Math.min(
        required(profile.band[1], 'band[1]') - 0.03,
        fraction + THREE.MathUtils.clamp(needed - fraction, 0, stormFrame.shift) * frame.storm
    );
}

// Définit `airNeed` (sol prédit et besoin de vue en plein saut) et renvoie la cible
// remontée à ce besoin en l'air. `aired` vaut vrai si le cavalier est en l'air avec un parcours.
function airTarget(state: CameraState, frame: CameraFrame, aired: boolean, rightEdge: number, target: number) {
    airNeed.ground = Infinity;
    airNeed.need = 0;
    if (!aired) {
        frame.landing.valid = false;
        return target;
    }
    const landing = frame.landing;
    predictLanding(state, landing);
    let ground = lowestGround(state, Math.min(landing.valid ? landing.x : rightEdge, rightEdge));
    if (landing.valid && landing.x <= rightEdge) ground = Math.min(ground, landing.ground);
    airNeed.ground = ground;
    airNeed.need = Math.min(
        airViewCap(frame.bounds, stageOf(state).clientHeight),
        airViewHeight(state.y, ground, AIR_TOP, AIR_GROUND)
    );
    return Math.max(target, airNeed.need);
}

function followTargetY(state: CameraState, profile: FrameProfile, airborne: boolean, yLead: number) {
    let targetY = clampCameraY(
        state,
        state.y,
        cameraYFor(state, state.y, airFraming(state, profile)) + vistaLift(state.x % ACT_LENGTH),
        profile.band
    );
    if (airborne) {
        targetY += yLead;
        if (airNeed.ground < Infinity) targetY = Math.min(targetY, cameraYFor(state, airNeed.ground, AIR_GROUND));
        targetY = Math.max(targetY, cameraYFor(state, state.y, AIR_TOP));
    }
    return targetY;
}

// --- damped follow from the base pose (without last frame's shake / kick).
function followPose(f: FollowCtx): Vec2 {
    const { frame, camera, step, still } = f;
    const baseX = camera.position.x - frame.offX;
    const baseY = camera.position.y - frame.offY;
    // Match follow time to the actual fixed steps on slow frames. RAF may
    // stall while the accumulator catches up by more than Timer's 50 ms cap.
    const damping = 1 - Math.exp(-FOLLOW_RATE * step);
    let x = THREE.MathUtils.lerp(baseX, f.targetX, damping);
    let y = THREE.MathUtils.lerp(baseY, f.targetY, damping);
    if (f.teleported) {
        frame.respawnFromX = baseX;
        frame.respawnFromY = baseY;
        frame.respawnT = still ? 1 : 0;
        frame.kick = 0;
        frame.kickV = 0;
        if (still) {
            x = f.targetX - f.lag;
            y = f.targetY - f.yLead;
        }
    }
    if (frame.respawnT < 1) {
        frame.respawnT = Math.min(1, frame.respawnT + step / RESPAWN_SECONDS);
        // Toward the steady pose the damped follow settles on (target − lead).
        const e = smootherstep(frame.respawnT);
        pose.x = THREE.MathUtils.lerp(frame.respawnFromX, f.targetX - f.lag, e);
        pose.y = THREE.MathUtils.lerp(frame.respawnFromY, f.targetY - f.yLead, e);
        return pose;
    }
    pose.x = x;
    pose.y = y;
    clampToBand(f, pose);
    return pose;
}

// Hard play-frame limits: the damped follow may lag (fast falls, sudden
// speed loss on a wipeout), but the rider never leaves its band, so the HUD
// zones stay clear. Jump apexes may rise above the band (AIR_TOP in big
// airs). A respawn ease is exempt (≤ RESPAWN_SECONDS).
function clampToBand(f: FollowCtx, p: Vec2) {
    const { state, frame, airborne, width, band } = f;
    const landing = frame.landing;
    const bandTop = required(band[2], 'band[2]');
    p.x = THREE.MathUtils.clamp(
        p.x,
        state.x + (0.5 - required(band[1], 'band[1]')) * width,
        state.x + (0.5 - required(band[0], 'band[0]')) * width
    );
    const top = airborne ? Math.min(bandTop - 0.08, AIR_TOP_HARD) : bandTop - 0.08;
    if (airborne && landing.valid && landing.t < LANDING_GUARD && state.vy < 0) {
        p.y = Math.min(p.y, cameraYFor(state, landing.ground, AIR_GROUND_HARD));
    }
    p.y = THREE.MathUtils.clamp(
        p.y,
        cameraYFor(state, state.y, top),
        cameraYFor(state, state.y, required(band[3], 'band[3]'))
    );
}

// Décalages de réaction à l'atterrissage (grands sauts) et secousse de dernière chance, en plus de la pose de base.
function updateKick(f: FollowCtx) {
    const { state, frame, still, running, airborne, teleported } = f;
    const grounded = !airborne;
    if (!teleported && grounded && !frame.wasGrounded && !still && running) {
        frame.kickV -= KICK_SPEED * kickSeverity(frame.airVy, frame.airTime) * (frame.viewHeight / 18);
    }
    if (airborne) {
        frame.airVy = state.vy;
        frame.airTime = state.airTime ?? 0;
    }
    frame.wasGrounded = grounded;
    if (still) {
        frame.kick = 0;
        frame.kickV = 0;
    } else stepKick(frame, f.step);
}

function lastChanceShake(state: CameraState, frame: CameraFrame): Vec2 {
    const storm = state.storm;
    const params = storm?.params;
    const closeness =
        storm && params && params.lastChanceGap > 0
            ? 1 - THREE.MathUtils.clamp((state.x - storm.x) / params.lastChanceGap, 0, 1)
            : 1;
    return shakeOffset(
        frame.time,
        SHAKE_AMP * frame.shake * (0.6 + 0.4 * closeness) * (frame.viewHeight / 18),
        frame.shakeOut
    );
}

function placeCamera(f: FollowCtx, x: number, y: number) {
    const { state, frame, camera } = f;
    updateKick(f);
    let offX = 0;
    let offY = frame.kick;
    if (frame.shake > 1e-3 && !f.still) {
        const shake = lastChanceShake(state, frame);
        offX += shake.x;
        offY += shake.y;
    }
    camera.position.x = x + offX;
    camera.position.y = y + offY;
    frame.offX = offX;
    frame.offY = offY;
    camera.lookAt(camera.position.x, camera.position.y - 1.4, -8);
    updateHazardCue(state, frame, f.source, x + f.width / 2);
    updateRiderScreen(state);
}
