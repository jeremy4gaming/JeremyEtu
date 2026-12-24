// What the camera tests share (a helper, not a test file): the real camera over the real simulation (bots/bots.ts), or
// over a rider that follows a script on a made-up course.
import { OrthographicCamera } from 'three/webgpu';
import type { RunMode } from '../../../Scripts/journey/run-mode.ts';
import type { Settings } from '../../../Scripts/journey/runtime/settings/stored.ts';
import type { JourneyState } from '../../../Scripts/journey/runtime/state.ts';
import type { BotState, Policy, RideSummary } from '../bots/bots.ts';
import { PITCH_COS, PITCH_SHIFT } from '../../../Scripts/journey/runtime/camera/tuning.ts';

export type ReducedMotion = Settings['reducedMotion'];
export type ScreenSpec = readonly [name: string, width: number, height: number];
export type FrameObserver<S = JourneyState> = ((state: S) => void) | null;
export interface ViewRect {
    left: number;
    right: number;
    height: number;
    width: number;
    fy: (y: number) => number;
    fx: (x: number) => number;
}
interface SyntheticHazard {
    x0: number;
    x1: number;
    kind?: string;
}
export interface SyntheticOptions {
    height?: (x: number) => number;
    rocks?: SyntheticHazard[];
    gaps?: SyntheticHazard[];
}
export interface SyntheticLevel {
    id: string;
    plan: { height: (x: number) => number; actPlan: (act: number) => object };
}
export interface BotRunOptions {
    mode?: RunMode;
    storm?: boolean;
    reducedMotion?: ReducedMotion;
}

export const Cam = await import('../../../Scripts/journey/runtime/camera.ts');
export const bots = await import('../bots/bots.ts');
const { createState } = await import('../../../Scripts/journey/runtime/state.ts');

// Screens: [name, width, height] (CSS px) covering every layout class.
export const SCREENS: readonly ScreenSpec[] = Object.freeze([
    ['desktop 1280×720', 1280, 720],
    ['desktop 1920×1080', 1920, 1080],
    ['ultrawide 2560×1080', 2560, 1080],
    ['compact 844×390', 844, 390],
    ['compact 667×375', 667, 375],
    ['tablet 768×1024', 768, 1024],
    ['portrait 390×844', 390, 844],
    ['portrait 360×800', 360, 800],
]);

export function cameraOf(width: number, height: number) {
    const half = Cam.frustumViewHeight(width) / 2,
        aspect = width / height;
    const camera = new OrthographicCamera(-half * aspect, half * aspect, half, -half);
    camera.position.set(8, 7, 32);
    return camera;
}

export function attach<S extends JourneyState>(
    state: S,
    width: number,
    height: number,
    reducedMotion: ReducedMotion = 'off'
): S {
    state.camera = cameraOf(width, height);
    state.size = { width, height };
    state.stage = { parentElement: { dataset: { screen: 'play' } } } as unknown as S['stage'];
    state.settings = { ...state.settings, reducedMotion };
    return state;
}

/** Where the world height `y` is on screen, from 0 at the top to 1 at the bottom: the inverse of cameraYFor. */
export const fractionIn = (pose: { camY: number; height: number }, y: number) =>
    0.5 - ((y - pose.camY) * PITCH_COS + PITCH_SHIFT) / pose.height;

/** The part of the world that the camera shows. */
export function view(state: JourneyState): ViewRect {
    const camera = state.camera!;
    const { zoom } = camera;
    const height = (camera.top - camera.bottom) / zoom;
    return {
        left: camera.position.x + camera.left / zoom,
        right: camera.position.x + camera.right / zoom,
        height,
        width: (camera.right - camera.left) / zoom,
        fy: (y: number) => fractionIn({ camY: camera.position.y, height }, y),
        fx: (x: number) => (x - camera.position.x - camera.left / zoom) / ((camera.right - camera.left) / zoom),
    };
}

// A flat (or bumpy) synthetic course: plan.height(x), no forks, hazards given
// as [{ x0, x1, kind }] (rocks) and chasms as [{ x0, x1 }].
export function syntheticLevel({ height = () => 0, rocks = [], gaps = [] }: SyntheticOptions = {}): SyntheticLevel {
    const inAct = (list: SyntheticHazard[], act: number) =>
        Object.freeze(
            list.filter((item) => Math.floor(item.x0 / 240) === act).map((item) => Object.freeze({ ...item }))
        );
    return {
        id: 'synthetic',
        plan: {
            height,
            actPlan: (act: number) =>
                Object.freeze({
                    act,
                    start: act * 240,
                    fork: null,
                    procedural: true,
                    difficulty: 0,
                    tier: 0,
                    gaps: inAct(gaps, act),
                    rocks: inAct(rocks, act),
                    phrases: Object.freeze([]),
                    relics: null,
                }),
        },
    };
}

// A scripted grounded rider (no Simulation): x advances at speed(t), y on the ground.
export function scriptedState(
    level: SyntheticLevel,
    width: number,
    height: number,
    reducedMotion: ReducedMotion = 'off'
): JourneyState {
    const state = createState();
    state.level = level as unknown as JourneyState['level'];
    state.playing = true;
    state.grounded = true;
    state.x = 2;
    state.y = level.plan.height(2) + 0.45;
    attach(state, width, height, reducedMotion);
    return state;
}

// Rides a scripted grounded rider for `seconds` at 60 Hz; speed(t) in u/s;
// onFrame(state, t) after each camera update.
export function rideScripted(
    state: JourneyState,
    seconds: number,
    speed: number | ((t: number) => number),
    onFrame: ((state: JourneyState, t: number) => void) | null = null,
    dt = 1 / 60
) {
    const frames = Math.round(seconds / dt);
    for (let i = 0; i < frames; i++) {
        const t = i * dt;
        state.speed = typeof speed === 'function' ? speed(t) : speed;
        state.x += state.speed * dt;
        state.y = state.level!.plan!.height(state.x) + 0.45;
        Cam.followRider(state, dt, dt);
        onFrame?.(state, t);
    }
}

// Real Simulation run (bots/bots.ts) with the camera attached, storm off
// unless asked. The camera runs once every two 120 Hz steps (60 fps).
export function botRun(
    id: string,
    seed: number,
    width: number,
    height: number,
    { mode = 'libre', storm = false, reducedMotion = 'off' }: BotRunOptions = {}
): BotState {
    const state = bots.makeRun(id, seed, mode);
    if (!storm) state.storm.enabled = false;
    attach(state, width, height, reducedMotion);
    Cam.snapCameraToSpawn(state);
    return state;
}

export function rideBot(
    state: BotState,
    policy: Policy,
    seconds: number,
    onFrame: FrameObserver<BotState> = null
): RideSummary {
    let steps = 0;
    return bots.ride(state, policy, seconds, {
        onStep: (s) => {
            if (++steps % 2 === 0) {
                Cam.followRider(s, 1 / 60, 1 / 60);
                onFrame?.(s);
            }
        },
    });
}
