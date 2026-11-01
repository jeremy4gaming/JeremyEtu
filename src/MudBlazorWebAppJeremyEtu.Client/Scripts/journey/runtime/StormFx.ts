// Horizons 3.0 V4 (VfxAgent): the Libre sandstorm front, which replaces the V3 flat plane.
//  - body: one merged mesh of layered billboards (VfxRules.STORM_LAYERS, drawn back
//    to front). Its TSL material uses two octaves of 2D Perlin noise that roll inside
//    the wall: a far shelf that leans forward behind the dunes, the main body just in
//    front of the crest, a low band of lifted sand running ahead of the front, and a
//    veil in front of the dunes. The veil ends ≥ 1.7 u behind the front, so it never
//    covers the rider before the catch (see the depth contract in VfxRules).
//  - streaks: the V3 dust-streak InstancedMesh. The streaks now blow forward from
//    inside the wall, always behind the rider (z ≤ 0.5), and they reach the left
//    screen edge from the first warning, before the wall itself shows.
//  - overlay: one screen quad in front of the camera (depthTest off). It darkens the
//    left edge as the danger rises and pulses in the last-chance window. On the catch
//    it fills the screen with sand over ENGULF_TIME, then rests as a veil behind the
//    results card.
//  - plume (V6, ISS-036): two screen-anchored quads of the same body mesh (same
//    material and draw call) that reach in from the left screen edge as the danger
//    rises: tendrils behind the rider and a low band of sand in front of the dunes
//    that always ends left of the rider (VfxRules.stormPlume). Narrow portrait
//    frames read the threat long before the true front can be on screen.
// Draw calls: body 1 (wall and / or plume) + streaks 1 while the storm shows,
// overlay 1 while the danger is ≥ ~0.5 or during the catch. That is ≤ 3, and 0
// when the danger is ≤ 0.5 (run start, grace period), off (Voyage / Zen) or reset.
// Per frame: uniform writes, ≤ 24 streak matrices, 4 transforms, 8 plume vertices
// (3 small attribute uploads). Nothing is allocated.
// Découpé en modules frères dans ./storm/ : géométrie, matériaux, plume, traînées et voile.
import * as THREE from 'three/webgpu';
import { stormPulse, stormDanger, stormPlume, engulfAmount, ENGULF_TIME, ENGULF_REST } from '../VfxRules.ts';
import type { StormPlume, vfxTier } from '../VfxRules.ts';
import type { BURST, createBurstPool } from '../Particles.ts';
import { terrainHeight } from './Track.ts';
import type { JourneyState } from './State.ts';
import { bodyGeometry, STORM_QUADS } from './storm/StormFxGeometry.ts';
import { bodyMaterial, createUniforms, overlayMaterial } from './storm/StormFxMaterials.ts';
import { writePlume } from './storm/StormFxPlume.ts';
import { updateStreaks } from './storm/StormFxStreaks.ts';
import { updateOverlay } from './storm/StormFxOverlay.ts';
import { rand, smooth01 } from './storm/StormFxMath.ts';

export type Camera = THREE.OrthographicCamera;
type BurstPool = ReturnType<typeof createBurstPool>;
type BurstPreset = typeof BURST.lift;
export type VfxTier = ReturnType<typeof vfxTier>;
type StormState = NonNullable<JourneyState['storm']>;

export interface WallLayer {
    name: string;
    kind: number;
    z: number;
    x0: number;
    y0: number;
    y1: number;
    front: number;
    lean: number;
    wobble: number;
    soft: number;
    shade: number;
    scroll: number;
    seed: number;
    plume?: false;
}
export interface PlumeQuad {
    name: string;
    plume: true;
    kind: number;
    z: number;
    shade: number;
    scroll: number;
}
export type StormQuad = WallLayer | PlumeQuad;
export type StormUniforms = ReturnType<typeof createUniforms>;
// Per-frame values shared by the effect steps. Lives on the StormFx instance and is
// rewritten each frame, so nothing is allocated.
export interface StormFrame {
    time: number;
    dt: number;
    bob: number;
    danger: number;
    lastChance: boolean;
    speed: number;
    caught: boolean;
    motion: boolean;
    viewW: number;
    left: number;
    riderOffset: number;
    roll: number;
    frontX: number;
    plumeOn: boolean;
    onScreen: boolean;
}
export interface StormFx {
    body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
    streaks: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    overlay: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicNodeMaterial>;
    uniforms: StormUniforms;
    capacity: number;
    baseY: number;
    engulfT: number;
    seed: number;
    streakColor: THREE.Color;
    liftClock: number;
    warnLevel: number;
    plume: StormPlume;
    plumeShown: boolean;
    frame: StormFrame;
}

const STREAK_COLOR = new THREE.Color(0xc9a27a);
const PARK_X = -10000;

// A runtime-state slot that must be set by the time this code runs.
function required<T>(value: T | null | undefined, what: string): T {
    if (value === null || value === undefined) throw new TypeError(`Journey ${what} is not ready`);
    return value;
}
const ROLL_MAX = 7; // u the front rolls on past the caught rider

export function createStormFx(state: JourneyState, streakCapacity: number): StormFx {
    const u = createUniforms();
    const body = new THREE.Mesh(bodyGeometry(), bodyMaterial(u));
    body.name = 'JourneyStormWall';
    body.frustumCulled = false;
    body.visible = false;
    body.renderOrder = -1; // before the other transparents: trail and dust stay on top of the far layers
    body.position.set(PARK_X, 0, 0);
    const streakMaterial = new THREE.MeshBasicMaterial({
        color: STREAK_COLOR,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        fog: false,
    });
    const streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.07), streakMaterial, streakCapacity);
    streaks.name = 'JourneyStormStreaks';
    streaks.frustumCulled = false;
    streaks.visible = false;
    streaks.count = streakCapacity;
    if (THREE.DynamicDrawUsage !== undefined) streaks.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
    const matrices = streaks.instanceMatrix.array;
    matrices.fill(0);
    for (let i = 0; i < streakCapacity; i++) matrices[i * 16 + 15] = 1;
    streaks.position.set(PARK_X, 0, 0);
    const overlay = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), overlayMaterial(u));
    overlay.name = 'JourneyStormOverlay';
    overlay.frustumCulled = false;
    overlay.visible = false;
    overlay.renderOrder = 60;
    overlay.position.set(PARK_X, 0, 0);
    required(state.scene, 'scene').add(body, streaks, overlay);
    const fx: StormFx = {
        body,
        streaks,
        overlay,
        uniforms: u,
        capacity: streakCapacity,
        baseY: NaN,
        engulfT: -1,
        seed: 1,
        streakColor: STREAK_COLOR.clone(),
        liftClock: 0,
        warnLevel: 0,
        plume: stormPlume(0, 'desktop', 1, 0),
        plumeShown: false,
        frame: emptyFrame(),
    };
    return fx;
}

function emptyFrame(): StormFrame {
    return {
        time: 0,
        dt: 0,
        bob: 0,
        danger: 0,
        lastChance: false,
        speed: 0,
        caught: false,
        motion: false,
        viewW: 0,
        left: 0,
        riderOffset: 0,
        roll: 0,
        frontX: 0,
        plumeOn: false,
        onScreen: false,
    };
}

// storm:caught → the engulf starts and the results wait ENGULF_TIME (state.stormHold).
export function startEngulf(state: JourneyState, fx: StormFx | null | undefined) {
    if (!fx || fx.engulfT >= 0) return;
    fx.engulfT = 0;
    state.stormHold = ENGULF_TIME;
}

// A warning level going up (storm:warn): a gust of lifted sand from the left edge.
export function stormGust(
    state: JourneyState,
    fx: StormFx | null | undefined,
    pool: BurstPool | null | undefined,
    preset: BurstPreset,
    level: number
) {
    const camera = state.camera;
    if (!fx || !pool || !camera || !(level > fx.warnLevel)) {
        if (fx) fx.warnLevel = level ?? 0;
        return;
    }
    fx.warnLevel = level;
    const zoom = camera.zoom || 1;
    const left = camera.position.x + camera.left / zoom;
    const ground = state.level ? terrainHeight(state, left + 2) : state.y;
    for (let i = 0; i < 4 + level * 2; i++) {
        pool.spawn(
            preset,
            left - 1 + rand(fx) * 3,
            ground + rand(fx) * 3.2,
            -0.6 + rand(fx) * 0.9,
            7 + rand(fx) * 5,
            0.4 + rand(fx) * 0.8,
            1 + rand(fx) * 0.6
        );
    }
}

// Per rendered frame. `tier` is VfxRules.vfxTier, and `motion` true = reduced motion.
// `pool` / `lift` are the burst pool and its 'lift' preset (ground sand at the front).
export function updateStormFx(
    state: JourneyState,
    fx: StormFx | null | undefined,
    delta: number,
    timestamp: number,
    tier: VfxTier,
    motion: boolean,
    pool: BurstPool | null | undefined,
    lift: BurstPreset | null | undefined
) {
    if (!fx) return;
    const storm = state.storm,
        camera = state.camera;
    const caught = !!storm?.caught;
    const live = !!storm?.enabled && (state.playing || (state.finished && caught));
    if (!caught) {
        fx.engulfT = -1;
        if (state.stormHold > 0) state.stormHold = 0;
    }
    if (!live || !camera) {
        hide(fx);
        if (!storm?.enabled || !caught) state.stormHold = 0;
        return;
    }
    setFrame(state, fx, camera, storm, delta, timestamp, motion);
    const f = fx.frame;
    writeUniforms(state, fx.uniforms, tier, f);
    updateBody(state, fx, camera, tier, f);
    if (f.onScreen) spawnLift(state, fx, tier, pool, lift, f);
    updateStreaks(state, fx, camera, tier, f);
    updateOverlay(state, fx, camera, f, advanceEngulf(state, fx, f));
}

function setFrame(
    state: JourneyState,
    fx: StormFx,
    camera: Camera,
    storm: StormState,
    delta: number,
    timestamp: number,
    motion: boolean
) {
    const f = fx.frame;
    const zoom = camera.zoom || 1;
    f.motion = motion;
    f.caught = !!storm.caught;
    f.dt = state.paused ? 0 : delta;
    f.viewW = (camera.right - camera.left) / zoom;
    f.left = camera.position.x + camera.left / zoom;
    f.time = timestamp * 0.001;
    f.bob = motion ? 0 : Math.sin(timestamp * 0.0017) * 0.3;
    // Grace period (storm.active false) reads as danger 0; a catch as 1.
    f.danger = stormDanger(storm);
    f.lastChance = storm.lastChance;
    f.speed = storm.speed;
    // Caught: the front keeps rolling over the rider (visual only; Storm.js froze
    // storm.x), through the engulf and CameraAgent's 1.3 s results hold.
    f.roll = fx.engulfT >= 0 ? Math.min(ROLL_MAX, fx.engulfT * Math.max(5, storm.speed) * 0.6) : 0;
    f.frontX = storm.x + f.roll;
    f.riderOffset = state.x - f.left;
    const layout = state.cameraFrame?.layout ?? 'desktop';
    const plume = stormPlume(f.danger, layout, f.viewW, f.riderOffset, fx.plume);
    f.plumeOn = !state.photo?.active && (plume.strength > 0.005 || plume.front.strength > 0.005);
    f.onScreen = f.frontX + 7 > f.left;
}

function writeUniforms(state: JourneyState, u: StormUniforms, tier: VfxTier, f: StormFrame) {
    u.time.value = f.motion ? f.time * 0.35 : f.time;
    u.detail.value = tier.stormDetail;
    u.tint.value = 1 - 0.55 * (state.environment?.shared?.nightFactor?.value ?? 0);
    u.pulse.value = stormPulse(f.time, f.lastChance, f.motion);
}

// Body: on screen once the leaning far layer can reach the left edge, or while
// the screen-anchored plume shows (the wall quads are then simply off screen).
function updateBody(state: JourneyState, fx: StormFx, camera: Camera, tier: VfxTier, f: StormFrame) {
    if (!f.onScreen && !f.plumeOn) {
        fx.body.visible = false;
        fx.baseY = NaN;
        return;
    }
    const ground = state.level ? terrainHeight(state, f.frontX) : state.y;
    fx.baseY = Number.isFinite(fx.baseY) ? fx.baseY + (ground - fx.baseY) * Math.min(1, f.dt * 3) : ground;
    fx.body.position.set(f.frontX + f.bob, fx.baseY, 0);
    const start = tier.stormLayerStart;
    fx.body.geometry.setDrawRange(start * 6, (STORM_QUADS.length - start) * 6);
    fx.uniforms.opacity.value = 0.8 + 0.15 * f.danger;
    fx.body.visible = true;
    writePlume(state, fx, f.plumeOn ? fx.plume : null, f.left, camera, f.frontX + f.bob);
}

// Ground sand lifted just ahead of the front.
function spawnLift(
    state: JourneyState,
    fx: StormFx,
    tier: VfxTier,
    pool: BurstPool | null | undefined,
    lift: BurstPreset | null | undefined,
    f: StormFrame
) {
    if (!pool || !lift || !(f.dt > 0)) return;
    fx.liftClock += f.dt * tier.stormLiftRate * (0.4 + 0.6 * f.danger);
    while (fx.liftClock >= 1) {
        fx.liftClock -= 1;
        const x = f.frontX - 2 + rand(fx) * 7;
        pool.spawn(
            lift,
            x,
            terrainHeight(state, x) + 0.1,
            -0.8 + rand(fx) * 1.1,
            f.speed * 0.5 + 1.5 + rand(fx) * 2,
            0.5 + rand(fx) * 0.9,
            0.8 + rand(fx) * 0.7
        );
    }
}

// Advances the catch engulf and the results hold; returns the engulf amount (0..1).
function advanceEngulf(state: JourneyState, fx: StormFx, f: StormFrame) {
    if (f.caught && fx.engulfT < 0) startEngulf(state, fx);
    if (fx.engulfT >= 0) fx.engulfT += f.dt;
    if (state.stormHold > 0) state.stormHold = Math.max(0, state.stormHold - f.dt);
    if (fx.engulfT < 0) return 0;
    // Behind the results card: the sand settles into a veil.
    const settle = smooth01((fx.engulfT - ENGULF_TIME - 0.5) / 1.2);
    return engulfAmount(fx.engulfT) - (1 - ENGULF_REST) * settle;
}

function hide(fx: StormFx) {
    fx.body.visible = false;
    fx.streaks.visible = false;
    fx.overlay.visible = false;
    fx.baseY = NaN;
}
