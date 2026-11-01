// Horizons 3.0 Flow V4 (CameraAgent) — camera test rig (not a test file):
// a three.js stub for Camera.js, a fake orthographic camera / stage, synthetic
// flat courses with hazards, and a runner that drives the real followRider at
// 60 Hz over the real Simulation step() (journey-bots.ts) or a scripted rider.
import { registerHooks } from 'node:module';
import type { CameraState } from '../../Scripts/journey/runtime/Camera.ts';
import type { JourneyState, RunMode } from '../../Scripts/journey/runtime/State.ts';
import type { ReducedMotionMode } from '../../Scripts/journey/runtime/Settings.ts';
import type { BotState, Policy, RideSummary } from './journey-bots.ts';

export type ScreenSpec = readonly [name: string, width: number, height: number];
export type RigState = CameraState;
export type FrameObserver<S = RigState> = ((state: S) => void) | null;
export interface FakeCamera {
    isOrthographicCamera: true;
    left: number;
    right: number;
    top: number;
    bottom: number;
    zoom: number;
    projections: number;
    position: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
    quaternion: { x: number; y: number; z: number; w: number };
    updateProjectionMatrix(): void;
    lookAt(): void;
}
export interface ViewRect {
    left: number;
    right: number;
    height: number;
    width: number;
    fy: (y: number) => number;
    fx: (x: number) => number;
}
export interface SyntheticHazard {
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
    plan: { height: (x: number) => number; actPlan: (act: number) => Readonly<Record<string, unknown>> };
}
export interface BotRunOptions {
    mode?: RunMode;
    storm?: boolean;
    reducedMotion?: ReducedMotionMode;
}

const threeStub = `
export const MathUtils = {
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothstep: (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
};
export class OrthographicCamera {}
// V6: Scenery.js (balloon sky band) builds two scratch Object3Ds at load and
// Groups per chunk; nothing else of three is used by the camera tests.
const vec = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; },
    setScalar(s) { return this.set(s, s, s); } });
export class Object3D { constructor() { this.position = vec(); this.scale = vec(); this.rotation = vec(); this.userData = {};
    this.matrix = { toArray() {} }; } updateMatrix() {} }
export class Group extends Object3D { constructor() { super(); this.children = []; } add(...objects) { this.children.push(...objects); } }`;
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'three/webgpu')
            return { url: `data:text/javascript,${encodeURIComponent(threeStub)}`, shortCircuit: true };
        return nextResolve(specifier, context);
    },
});

export const Cam = await import('../../Scripts/journey/runtime/Camera.ts');
export const bots = await import('./journey-bots.ts');
const { createState } = await import('../../Scripts/journey/runtime/State.ts');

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

export function fakeCamera(width: number, height: number): FakeCamera {
    const h = Cam.frustumViewHeight(width),
        aspect = width / height;
    // Camera.js always looks at (x, y − 1.4, −8) from z 32: a fixed pitch about x.
    const pitch = Math.atan2(1.4, 40);
    return {
        isOrthographicCamera: true,
        left: (-h * aspect) / 2,
        right: (h * aspect) / 2,
        top: h / 2,
        bottom: -h / 2,
        zoom: 1,
        projections: 0,
        position: {
            x: 8,
            y: 7,
            z: 32,
            set(x: number, y: number, z: number) {
                this.x = x;
                this.y = y;
                this.z = z;
            },
        },
        quaternion: { x: -Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) },
        updateProjectionMatrix() {
            this.projections++;
        },
        lookAt() {},
    };
}

export function attach<S extends RigState>(
    state: S,
    width: number,
    height: number,
    reducedMotion: ReducedMotionMode = 'off'
): S {
    state.camera = fakeCamera(width, height) as unknown as S['camera'];
    state.stage = {
        clientWidth: width,
        clientHeight: height,
        parentElement: { dataset: { screen: 'play' } },
    } as unknown as S['stage'];
    state.settings = { ...state.settings, reducedMotion } as S['settings'];
    return state;
}

// Visible world rectangle of the current pose (x range, and the vertical
// fraction helper from Camera.js).
export function view(state: RigState): ViewRect {
    const camera = state.camera!,
        zoom = camera.zoom || 1;
    return {
        left: camera.position.x + camera.left / zoom,
        right: camera.position.x + camera.right / zoom,
        height: (camera.top - camera.bottom) / zoom,
        width: (camera.right - camera.left) / zoom,
        fy: (y: number) => Cam.screenFractionY(state, y),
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
    reducedMotion: ReducedMotionMode = 'off'
): RigState {
    const state = createState() as RigState;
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
    state: RigState,
    seconds: number,
    speed: number | ((t: number) => number),
    onFrame: ((state: RigState, t: number) => void) | null = null,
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

// Real Simulation run (journey-bots) with the camera attached, storm off
// unless asked. The camera runs once every two 120 Hz steps (60 fps).
export function botRun(
    id: string,
    seed: number,
    width: number,
    height: number,
    { mode = 'libre', storm = false, reducedMotion = 'off' }: BotRunOptions = {}
): BotState {
    const state = bots.makeRun(id, seed, mode);
    if (!storm && state.storm) state.storm.enabled = false;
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
