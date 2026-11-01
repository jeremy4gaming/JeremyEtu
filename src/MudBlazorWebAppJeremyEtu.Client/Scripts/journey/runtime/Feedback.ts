// Player-facing feedback: notices (announce priority queue), landing ring,
// pickup confirmation ring, speed streaks and the R2 mechanic cues (grind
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
import * as THREE from 'three/webgpu';
import { createBurstPool, createFlowRibbon, BURST } from '../Particles.ts';
import { vfxTier, VFX_CAPACITY, speedStreakCount, flowVisual, FLOW_WARM } from '../VfxRules.ts';
import { ACT_LENGTH, actLayout } from '../WorldSequence.ts';
import { createStormFx, updateStormFx, startEngulf, stormGust } from './StormFx.ts';
import { prefersReducedMotion } from './Settings.ts';
import { course, terrainHeight, pathHeight } from './Track.ts';
import type { JourneyState, JourneyLevel, TrackRoute } from './State.ts';
import type { Mesh, RingGeometry, MeshBasicMaterial, InstancedMesh, Color, Object3D } from 'three/webgpu';
import type { FlowVisual } from '../VfxRules.ts';
import type { buildStory } from '../Story.ts';
import type { Obstacle } from '../WorldSequence.ts';

export type RingMesh = Mesh<RingGeometry, MeshBasicMaterial>;
export type SpeedStreaks = { mesh: InstancedMesh; relative: Float32Array };
// the last launch (state.lastLaunch)
export type LaunchInfo = { x: number; t: number; speed: number; perfect?: boolean; route?: TrackRoute };
// state.vfx
export type FeedbackVfx = {
    pool: ReturnType<typeof createBurstPool>;
    ribbon: ReturnType<typeof createFlowRibbon>;
    storm: ReturnType<typeof createStormFx>;
    streaks: SpeedStreaks | null;
    tier: ReturnType<typeof vfxTier>;
    motion: boolean;
    keeperMeshes: Mesh[];
    flow: number;
    flowLevel: number;
    visual: FlowVisual;
    trailWarm: number;
    trailBase: Color | null;
    warm: Color;
    lastLaunchT: number;
    landingPending: boolean;
    chasmClock: number;
    seed: number;
    lastX: number;
    color: { r: number; g: number; b: number };
};
// state.memoryRelics
export type MemoryRelicPool = {
    bells: InstancedMesh;
    halos: InstancedMesh;
    story: ReturnType<typeof buildStory> | null;
    first: number;
    pop: Float64Array;
    seen: Uint8Array;
    dummy: Object3D;
};

// Created right after the world (scene child order is preserved).
export function createFeedback(state: JourneyState, level: JourneyLevel) {
    const scene = state.scene;
    if (!scene) return;
    state.landingPulse = new THREE.Mesh(
        new THREE.RingGeometry(0.35, 0.44, 32),
        new THREE.MeshBasicMaterial({
            color: level.accentColor,
            transparent: true,
            opacity: 0.0,
            side: THREE.DoubleSide,
            depthWrite: false,
        })
    );
    state.landingPulse.position.set(-100, -100, 0.2);
    scene.add(state.landingPulse);
    state.pickupConfirmation = new THREE.Mesh(
        new THREE.RingGeometry(0.22, 0.29, 20),
        new THREE.MeshBasicMaterial({
            color: level.accentColor,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
        })
    );
    state.pickupConfirmation.visible = false;
    scene.add(state.pickupConfirmation);
    createVfx(state);
    // Voyage only, created lazily on the first frame with a story (Libre/Zen scenes unchanged).
    state.memoryRelics = null;
}

// --- V4 VFX objects -----------------------------------------------------------
function createVfx(state: JourneyState) {
    const scene = state.scene;
    if (!scene) return;
    const pool = createBurstPool(THREE, VFX_CAPACITY.burst);
    const ribbon = createFlowRibbon(THREE, VFX_CAPACITY.ribbon);
    const storm = createStormFx(state, VFX_CAPACITY.stormStreaks);
    const streaks = createSpeedStreaks(state);
    scene.add(pool.mesh, ribbon.mesh);
    // Render.js warm-up keeps using these two names (storm body + dust streaks).
    state.stormWall = { wall: storm.body, streaks: storm.streaks };
    state.speedStreaks = streaks ? [streaks.mesh] : [];
    state.sparkPool = null; // grind sparks live in the burst pool since V4
    state.stormHold = 0;
    state.vfx = {
        pool,
        ribbon,
        storm,
        streaks,
        tier: vfxTier(state.performance?.tier),
        motion: false,
        // Plain meshes whose pipelines World.createPipelineKeepers holds warm.
        keeperMeshes: [pool.mesh, ribbon.mesh, storm.body, storm.overlay],
        flow: 0,
        flowLevel: 1,
        visual: flowVisual(1, 0, { ribbon: 0, width: 0, aura: 0, streakBoost: 0, trailWarm: 0 }),
        trailWarm: 0,
        trailBase: state.trailMaterial ? state.trailMaterial.color.clone() : null,
        warm: new THREE.Color(FLOW_WARM.r, FLOW_WARM.g, FLOW_WARM.b),
        lastLaunchT: state.lastLaunch?.t ?? -1,
        landingPending: false,
        chasmClock: 0,
        seed: 7,
        lastX: state.x,
        color: { r: 0, g: 0, b: 0 },
    };
    subscribeVfx(state);
}

function createSpeedStreaks(state: JourneyState): SpeedStreaks | null {
    const asset = state.assets?.scenery.getObjectByName('WindStreak');
    // Assigned inside the traverse callback, so the initial `null` must not narrow.
    let source = null as Mesh | null;
    asset?.traverse((object) => {
        if (!source && (object as Mesh).isMesh) source = object as Mesh;
    });
    if (!asset || !source) return null;
    // The mesh transform relative to the asset node (the old clones kept it).
    asset.updateMatrixWorld(true);
    const relative = new THREE.Matrix4().copy(asset.matrixWorld).invert().multiply(source.matrixWorld);
    const mesh = new THREE.InstancedMesh(source.geometry, source.material, VFX_CAPACITY.speedStreaks);
    mesh.name = 'JourneySpeedStreaks';
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.count = 1; // one parked zero-scale instance keeps the warm-up drawable
    if (THREE.DynamicDrawUsage !== undefined) mesh.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
    mesh.instanceMatrix.array.fill(0);
    mesh.position.set(-100, -100, 0);
    state.scene?.add(mesh);
    return { mesh, relative: Float32Array.from(relative.elements) };
}

// Gameplay bus → VFX. Closures are made once per level scene; the previous
// scene's listeners are removed first (the bus outlives scenes).
function subscribeVfx(state: JourneyState) {
    state.vfxOff?.();
    state.vfxOff = null;
    const bus = state.events;
    if (!bus || typeof bus.on !== 'function') return;
    const vfx = state.vfx;
    if (!vfx) return;
    const live = () => state.vfx === vfx;
    const offs = [
        bus.on('run:start', () => {
            if (live()) resetVfx(state);
        }),
        bus.on('landing', () => {
            if (live()) vfx.landingPending = true;
        }),
        bus.on('obstacle:clear', (payload) => {
            if (live() && (payload as { close?: boolean }).close) closeCallRock(state);
        }),
        bus.on('gap:clear', (payload) => {
            if (live() && (payload as { close?: boolean }).close)
                closeCallGap(state, (payload as { gapId: number }).gapId);
        }),
        bus.on('wipeout', (payload) => {
            if (live()) debrisPuff(state, (payload as { cause?: string | null }).cause ?? null, 1);
        }),
        bus.on('obstacle:hit', (payload) => {
            if (live() && !(state.wipeout > 0)) debrisPuff(state, (payload as { kind: string }).kind, 0.5);
        }),
        bus.on('flow:start', () => {
            if (live()) flowBurst(state);
        }),
        bus.on('storm:warn', (payload) => {
            if (live()) stormGust(state, vfx.storm, vfx.pool, BURST.lift, (payload as { level: number }).level);
        }),
        bus.on('storm:caught', () => {
            if (live()) startEngulf(state, vfx.storm);
        }),
    ];
    state.vfxOff = () => {
        for (const off of offs) off();
    };
}

// Restart / replay: nothing from the previous run lingers.
function resetVfx(state: JourneyState) {
    const vfx = state.vfx;
    if (!vfx) return;
    vfx.pool.clear();
    vfx.ribbon.clear();
    vfx.flow = 0;
    vfx.landingPending = false;
    vfx.lastLaunchT = state.lastLaunch?.t ?? -1;
    vfx.storm.engulfT = -1;
    vfx.storm.warnLevel = 0;
    vfx.lastX = state.x;
    state.stormHold = 0;
    applyTrailWarmth(vfx, state, 0);
}

function rand(vfx: FeedbackVfx) {
    vfx.seed = (Math.imul(vfx.seed, 1664525) + 1013904223) >>> 0;
    return vfx.seed / 4294967296;
}

// Grind sparks / stone dust (R2), now from the shared burst pool.
function spawnSparks(state: JourneyState, count: number, spread: number, lift: number, direction: number = -1) {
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

// --- V4 event bursts ------------------------------------------------------------
// Perfect launch: a small bright ring + sparks at the crest, dust kicked back.
function crestSpark(state: JourneyState, launch: LaunchInfo) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    const y = pathHeight(state, launch.x, launch.route ?? state.route) + 0.04;
    pool.spawn(BURST.crestRing, launch.x, y + 0.05, 0.5);
    const sparks = vfx.motion ? 2 : 3;
    for (let i = 0; i < sparks; i++) {
        pool.spawn(BURST.spark, launch.x + 0.1, y + 0.1, 0.55, 1.5 + i * 1.4 + launch.speed * 0.08, 3.6 + i * 1.2);
    }
    for (let i = 0; i < 4; i++) {
        pool.spawn(
            BURST.dust,
            launch.x - 0.2 - i * 0.15,
            y + 0.05,
            0.3 + i * 0.05,
            -(1.4 + i * 0.8),
            0.35 + i * 0.2,
            0.75
        );
    }
}

// Landing on a down-face with a speed gain (state.lastLandingBoost): speed lines.
function boostLines(state: JourneyState, boost: number) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    const lines = vfx.motion ? 3 : 5;
    for (let i = 0; i < lines; i++) {
        pool.spawn(
            BURST.speedLine,
            state.x - 0.9 - (i % 2) * 0.45,
            state.y - 0.35 + i * 0.22,
            0.6,
            -(5 + boost * 1.4 + i * 0.6),
            0
        );
    }
    pool.spawn(BURST.dust, state.x - 0.4, state.y - 0.4, 0.4, -2.2, 0.4, 0.8);
}

// « AU RAS ! » over a rock: a thin flash on its top edge (white core; cyan and warm
// fringes in the full tier without reduced motion), behind the rider (z 0.8).
function closeCallRock(state: JourneyState) {
    const layout = actLayout(course(state), Math.floor(state.x / ACT_LENGTH));
    const rocks = layout?.rocks;
    if (!rocks) return;
    let rock: Obstacle | null = null;
    for (let i = 0; i < rocks.length; i++)
        if (rocks[i].id === state.obstacleCursor) {
            rock = rocks[i];
            break;
        }
    if (!rock) return;
    edgeFlash(state, rock.x, terrainHeight(state, rock.x) + rock.height * 0.93, 0.8, rock.width * 0.6);
}

// « AU RAS ! » over a chasm: the flash runs along the far lip.
function closeCallGap(state: JourneyState, gapId: number) {
    const act = Math.floor(state.x / ACT_LENGTH);
    for (let a = act; a >= Math.max(0, act - 1); a--) {
        const gaps = actLayout(course(state), a)?.gaps;
        if (!gaps) continue;
        for (let i = 0; i < gaps.length; i++) {
            const gap = gaps[i];
            if (gap.id !== gapId) continue;
            edgeFlash(state, gap.x1 + 0.35, gap.lipY1 + 0.08, 0.2, 1.4);
            return;
        }
    }
}

const FRINGE_COOL = Object.freeze({ r: 0.35, g: 1.5, b: 2.2 });
const FRINGE_WARM = Object.freeze({ r: 2.2, g: 0.55, b: 0.7 });
const FLASH_SOFT = Object.freeze({ r: 1.25, g: 1.25, b: 1.2 });

function edgeFlash(state: JourneyState, x: number, y: number, z: number, width: number) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    const stretch = Math.max(2, width / BURST.flash.size0);
    if (vfx.tier.chromatic && !vfx.motion) {
        pool.spawn(BURST.flash, x - 0.04, y + 0.05, z - 0.01, 0, 0, 1.25, stretch, FRINGE_COOL);
        pool.spawn(BURST.flash, x + 0.04, y - 0.05, z - 0.01, 0, 0, 1.25, stretch, FRINGE_WARM);
        pool.spawn(BURST.flash, x, y, z, 0, 0, 1, stretch);
    } else {
        pool.spawn(BURST.flash, x, y, z, 0, 0, 1, stretch, vfx.motion ? FLASH_SOFT : null);
    }
}

// Wipeout / rock hit: dark chips and a dust puff at the rider (behind it).
function debrisPuff(state: JourneyState, cause: string | null | undefined, amount: number) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    const ground = state.level ? pathHeight(state, state.x) : state.y - 0.45;
    const rocky = cause === 'rock' || cause === 'pillar';
    const chips = Math.round((rocky ? 6 : 3) * amount);
    for (let i = 0; i < chips; i++) {
        pool.spawn(
            BURST.chip,
            state.x + 0.3,
            ground + 0.25,
            0.6,
            (i - chips / 2) * 1.3 + 1 + rand(vfx),
            3 + (i % 3) * 1.4 + rand(vfx),
            0.8 + rand(vfx) * 0.5,
            NaN,
            null,
            rand(vfx) * 3
        );
    }
    const puffs = Math.max(1, Math.round((rocky ? 3 : 4) * amount));
    for (let i = 0; i < puffs; i++) {
        pool.spawn(
            rocky ? BURST.debris : BURST.dust,
            state.x + (i - puffs / 2) * 0.35,
            ground + 0.15,
            0.5 + i * 0.03,
            (i - puffs / 2) * 0.9,
            0.5 + rand(vfx) * 0.6,
            rocky ? 1 : 1.1
        );
    }
}

// flow:start: a warm ring bursting from the rider plus a soft glow.
function flowBurst(state: JourneyState) {
    const vfx = state.vfx;
    if (!vfx) return;
    const pool = vfx.pool;
    pool.spawn(BURST.flowGlow, state.x, state.y, 0.45);
    pool.spawn(BURST.flowRing, state.x, state.y, 0.5, 0, 0, vfx.motion ? 0.7 : 1);
}

// Chasms on screen: sand trickling off both lips into the void.
function chasmDust(state: JourneyState, dt: number) {
    const vfx = state.vfx,
        camera = state.camera,
        source = course(state);
    if (!vfx || !source || !camera || !(dt > 0)) return;
    vfx.chasmClock += dt * vfx.tier.chasmRate;
    if (vfx.chasmClock < 1) return;
    vfx.chasmClock -= Math.floor(vfx.chasmClock);
    const zoom = camera.zoom || 1;
    const left = camera.position.x + camera.left / zoom - 2,
        right = camera.position.x + camera.right / zoom + 2;
    for (let act = Math.max(0, Math.floor(left / ACT_LENGTH)); act * ACT_LENGTH < right; act++) {
        const gaps = actLayout(source, act)?.gaps;
        if (!gaps) continue;
        for (let i = 0; i < gaps.length; i++) {
            const gap = gaps[i];
            if (gap.x1 < left || gap.x0 > right) continue;
            vfx.pool.spawn(
                BURST.grain,
                gap.x0 + rand(vfx) * 0.5,
                gap.lipY0 - 0.05,
                -1.2 + rand(vfx) * 0.8,
                0.3 + rand(vfx) * 0.4,
                -0.2,
                0.8 + rand(vfx) * 0.5
            );
            vfx.pool.spawn(
                BURST.grain,
                gap.x1 - rand(vfx) * 0.5,
                gap.lipY1 - 0.05,
                -1.2 + rand(vfx) * 0.8,
                -(0.3 + rand(vfx) * 0.4),
                -0.2,
                0.8 + rand(vfx) * 0.5
            );
        }
    }
}

function applyTrailWarmth(vfx: FeedbackVfx, state: JourneyState, warm: number) {
    if (!vfx.trailBase || !state.trailMaterial) return;
    if (Math.abs(warm - vfx.trailWarm) < 0.004 && !(warm === 0 && vfx.trailWarm !== 0)) return;
    vfx.trailWarm = warm;
    state.trailMaterial.color.copy(vfx.trailBase).lerp(vfx.warm, Math.min(1, warm));
}

// Flow on/off easing, ribbon + aura, trail warmth.
function updateFlowFx(state: JourneyState, dt: number) {
    const vfx = state.vfx,
        flow = state.flow;
    if (!vfx) return;
    const on = !!flow?.enabled && !!flow.active && state.playing && !(state.wipeout > 0);
    if (on) vfx.flowLevel = flow.level || 1;
    vfx.flow += ((on ? 1 : 0) - vfx.flow) * Math.min(1, dt * (on ? 5 : 1.6));
    if (!on && vfx.flow < 0.003) vfx.flow = 0;
    const visual = flowVisual(vfx.flowLevel, vfx.flow, vfx.visual);
    vfx.ribbon.setLimit(vfx.tier.ribbon);
    vfx.ribbon.update(dt, state.x, state.y - 0.2, visual.ribbon, visual.width, visual.aura);
    applyTrailWarmth(vfx, state, visual.trailWarm);
}

// Speed streaks: one InstancedMesh (T·S·assetLocal per instance, camera-anchored).
function updateSpeedStreaks(state: JourneyState, timestamp: number) {
    const vfx = state.vfx,
        camera = state.camera;
    const streaks = vfx?.streaks;
    if (!vfx || !streaks || !camera) return;
    const flowing = vfx.flow > 0.05;
    const capacity = Math.min(VFX_CAPACITY.speedStreaks, flowing ? vfx.tier.flowStreaks : vfx.tier.speedStreaks);
    const boost = vfx.visual.streakBoost;
    const count = state.playing ? speedStreakCount(state.speed, capacity, boost, vfx.motion) : 0;
    if (count === 0) {
        streaks.mesh.visible = false;
        return;
    }
    const rush = Math.min(1.4, Math.max(0, (state.speed - 10) / 18) + boost);
    const camX = camera.position.x,
        camY = camera.position.y;
    const m = streaks.relative,
        out = streaks.mesh.instanceMatrix.array;
    const sx = 0.65 + rush * 1.6,
        sy = 0.6;
    // CameraAgent V4 zoom (view up to ~53 u wide): the pattern spreads with 1 / zoom.
    const spread = 1 / (camera.zoom || 1);
    for (let index = 0; index < count; index++) {
        const cycle = (timestamp * (0.0002 + rush * 0.0005) + index * 0.618) % 1;
        const px = (16 - cycle * 38) * spread,
            py = (-5 + (index % 5) * 2.1) * spread,
            pz = 3.8 - index * 0.18;
        const o = index * 16;
        for (let c = 0; c < 4; c++) {
            out[o + c * 4] = sx * m[c * 4];
            out[o + c * 4 + 1] = sy * m[c * 4 + 1];
            out[o + c * 4 + 2] = m[c * 4 + 2];
            out[o + c * 4 + 3] = m[c * 4 + 3];
        }
        out[o + 12] += px;
        out[o + 13] += py;
        out[o + 14] += pz;
    }
    streaks.mesh.position.set(camX, camY, 0);
    streaks.mesh.count = count;
    streaks.mesh.instanceMatrix.needsUpdate = true;
    streaks.mesh.visible = true;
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

// Priority 2: landing result; 1: milestone / memory / first-time mechanic hint;
// 0: pickups / route hints. One deferred reward avoids overwriting a
// simultaneous trick landing. hold/duration (ms, optional): the onboarding hints
// hold a little longer so a pickup cannot wipe them before they are read.
const NOTICE_DURATION = 1800;

export function announce(
    state: JourneyState,
    message: string,
    priority: number = 0,
    deferOnEqual: boolean = false,
    hold: number = -1,
    duration: number = NOTICE_DURATION
) {
    const now = performance.now();
    if (
        (priority < state.noticePriority || (deferOnEqual && priority === state.noticePriority)) &&
        now < state.noticeHoldUntil
    ) {
        if (priority === 1) state.pendingMilestone = message;
        else if (deferOnEqual) state.pendingReward = message;
        return;
    }
    if (priority === 0 && state.pendingMilestone) return;
    if (priority === 1) state.pendingMilestone = null;
    state.notice = message;
    state.noticeUntil = now + duration;
    state.noticePriority = priority;
    state.noticeHoldUntil = now + (hold >= 0 ? hold : priority === 2 ? 950 : priority === 1 ? 700 : 0);
}

// true when a notice of `priority` would show right now without cutting or
// queueing behind anything (no live hold of an equal/higher notice, nothing
// deferred). Onboarding hints wait for this instead of taking the single
// deferred slot a milestone or a reward may need.
export function noticeFree(state: JourneyState, priority: number) {
    if (state.pendingMilestone || state.pendingReward) return false;
    return !(priority <= state.noticePriority && performance.now() < state.noticeHoldUntil);
}

// Gust edges: fire above GUST_ON, re-arm below GUST_OFF (hysteresis, no flicker).
const GUST_ON = 0.55,
    GUST_OFF = 0.25;

// true when a gust dust puff should fire this frame (pure edge logic, state.gustCue).
function gustCueEdge(state: JourneyState) {
    const weather = state.weather;
    const gust = weather && weather.gust > 0 ? weather.gust : 0;
    if (state.gustCue && gust < GUST_OFF) state.gustCue = 0;
    if (
        state.gustCue ||
        gust < GUST_ON ||
        state.mode === 'zen' ||
        !state.playing ||
        state.finished ||
        state.userPaused ||
        state.photo?.active ||
        !state.grounded ||
        state.rail ||
        state.wipeout > 0
    )
        return false;
    state.gustCue = 1;
    return true;
}

// Per rendered frame (after the camera has moved).
export function updateFeedback(state: JourneyState, delta: number, timestamp: number) {
    const vfx = state.vfx;
    const dt = state.paused ? 0 : delta;
    if (vfx) {
        vfx.tier = vfxTier(state.performance?.tier);
        vfx.motion = prefersReducedMotion(state.settings);
        vfx.pool.setLimit(vfx.tier.burst);
        // A restart without run:start (x jumped back): drop the old run's effects.
        if (state.x < vfx.lastX - 8) resetVfx(state);
        vfx.lastX = state.x;
        if (gustCueEdge(state)) spawnSparks(state, 5, 2.4, 1.1, state.weather && state.weather.headwind < 0 ? 1 : -1);
        // Polled edges (read after step(), whose values they need).
        const launch = state.lastLaunch;
        if (launch && launch.t !== vfx.lastLaunchT) {
            vfx.lastLaunchT = launch.t;
            if (launch.perfect && launch.t >= 0 && state.playing) crestSpark(state, launch);
        }
        if (vfx.landingPending) {
            vfx.landingPending = false;
            if (state.lastLandingBoost >= 0.5 && state.playing) boostLines(state, state.lastLandingBoost);
        }
        if (state.level && state.playing) chasmDust(state, dt);
        updateFlowFx(state, dt);
        updateStormFx(state, vfx.storm, delta, timestamp, vfx.tier, vfx.motion, vfx.pool, BURST.lift);
        vfx.pool.update(dt, Math.round(state.x), Math.round(state.y));
        updateSpeedStreaks(state, timestamp);
    }
    if (state.story) updateMemoryRelics(state, delta, timestamp);
    if (state.landingPulse?.visible) {
        const growth = delta * state.pulseGrowth;
        state.landingPulse.scale.x += growth * (state.pulseEllipse ? 1.55 : 1);
        state.landingPulse.scale.y += growth;
        state.landingPulse.material.opacity = Math.max(
            0,
            state.landingPulse.material.opacity - delta * state.pulseFade
        );
        if (state.landingPulse.material.opacity <= 0.001) state.landingPulse.visible = false;
    }
    if (state.pickupConfirmation?.visible) {
        state.pickupTime = Math.max(0, state.pickupTime - delta);
        state.pickupConfirmation.visible = state.pickupTime > 0;
        state.pickupConfirmation.material.opacity = (0.58 * state.pickupTime) / 0.16;
        state.pickupConfirmation.scale.setScalar(1 + (1 - state.pickupTime / 0.16) * 0.45);
    }
}

// --- Voyage memories (« souvenirs »): small warm brass bells with a soft halo ---
// Two InstancedMeshes (bell + additive halo), 6 slots = the current and next
// chapter's 3 memories each. No textures; the bright colour feeds the bloom.
// A found memory pops (swells and fades for MEMORY_POP s), then stays hidden.
const MEMORY_SLOTS = 6;
const MEMORY_POP = 0.45;
const MEMORY_VIEW = 90; // u around the rider where relics are drawn

function createMemoryRelics(state: JourneyState): MemoryRelicPool {
    const profile = [
        [0.02, 0.44],
        [0.07, 0.42],
        [0.1, 0.36],
        [0.12, 0.24],
        [0.15, 0.12],
        [0.22, 0.03],
        [0.25, 0],
        [0.21, 0.01],
        [0.13, 0.1],
        [0.1, 0.22],
        [0.06, 0.34],
        [0.02, 0.37],
    ].map(([x, y]) => new THREE.Vector2(x, y - 0.2));
    const bellMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.3, 0.55) });
    const haloMaterial = new THREE.MeshBasicMaterial({
        color: 0xffc978,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    const bells = new THREE.InstancedMesh(new THREE.LatheGeometry(profile, 10), bellMaterial, MEMORY_SLOTS);
    const halos = new THREE.InstancedMesh(new THREE.RingGeometry(0.28, 0.62, 24), haloMaterial, MEMORY_SLOTS);
    for (const mesh of [bells, halos]) {
        mesh.name = mesh === bells ? 'JourneyMemoryBells' : 'JourneyMemoryHalos';
        mesh.frustumCulled = false;
        mesh.visible = false;
        if (THREE.DynamicDrawUsage !== undefined) mesh.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
        mesh.instanceMatrix.array.fill(0);
        state.scene?.add(mesh);
    }
    state.memoryRelics = {
        bells,
        halos,
        story: null,
        first: -1,
        pop: new Float64Array(MEMORY_SLOTS),
        seen: new Uint8Array(MEMORY_SLOTS),
        dummy: new THREE.Object3D(),
    };
    return state.memoryRelics;
}

function writeRelic(
    pool: MemoryRelicPool,
    slot: number,
    x: number,
    y: number,
    z: number,
    scale: number,
    sway: number,
    spin: number
) {
    const dummy = pool.dummy;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, spin, sway);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    pool.bells.setMatrixAt(slot, dummy.matrix);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(scale * (0.9 + 0.1 * Math.sin(spin * 1.7)));
    dummy.position.z = z - 0.05;
    dummy.updateMatrix();
    pool.halos.setMatrixAt(slot, dummy.matrix);
}

function hideRelic(pool: MemoryRelicPool, slot: number) {
    const offset = slot * 16;
    const bells = pool.bells.instanceMatrix.array,
        halos = pool.halos.instanceMatrix.array;
    bells[offset] = bells[offset + 5] = bells[offset + 10] = 0;
    halos[offset] = halos[offset + 5] = halos[offset + 10] = 0;
}

function updateMemoryRelics(state: JourneyState, delta: number, timestamp: number) {
    if (!state.scene || !state.storyFound) return;
    const pool = state.memoryRelics ?? createMemoryRelics(state);
    const story = state.story;
    if (!story) return;
    const chapters = story.chapters;
    const first = state.storyChapter ?? 0;
    // A new story or chapter window: slots are re-bound, nothing pops.
    if (pool.story !== state.story || pool.first !== first) {
        pool.story = state.story;
        pool.first = first;
        pool.pop.fill(0);
        for (let slot = 0; slot < MEMORY_SLOTS; slot++) {
            const memory = chapters[first + ((slot / 3) | 0)]?.memories[slot % 3];
            pool.seen[slot] = memory ? state.storyFound[memory.slot] : 1;
        }
    }
    const t = timestamp * 0.001;
    let visible = false;
    for (let slot = 0; slot < MEMORY_SLOTS; slot++) {
        const memory = chapters[first + ((slot / 3) | 0)]?.memories[slot % 3];
        if (!memory || Math.abs(memory.x - state.x) > MEMORY_VIEW) {
            hideRelic(pool, slot);
            continue;
        }
        const found = state.storyFound[memory.slot] === 1;
        if (found && !pool.seen[slot]) {
            pool.seen[slot] = 1;
            pool.pop[slot] = MEMORY_POP;
        }
        const phase = slot * 1.9;
        const bob = Math.sin(t * 2.1 + phase) * 0.12;
        if (found) {
            if (pool.pop[slot] <= 0) {
                hideRelic(pool, slot);
                continue;
            }
            pool.pop[slot] = Math.max(0, pool.pop[slot] - delta);
            const k = pool.pop[slot] / MEMORY_POP;
            writeRelic(
                pool,
                slot,
                memory.x,
                memory.y + bob + (1 - k) * 0.6,
                -1.2,
                1.35 * (1 + (1 - k) * 1.2) * k,
                0,
                t * 6 + phase
            );
        } else {
            writeRelic(
                pool,
                slot,
                memory.x,
                memory.y + bob,
                -1.2,
                1.35,
                Math.sin(t * 1.7 + phase) * 0.22,
                t * 0.9 + phase
            );
        }
        visible = true;
    }
    pool.bells.visible = pool.halos.visible = visible;
    pool.bells.instanceMatrix.needsUpdate = true;
    pool.halos.instanceMatrix.needsUpdate = true;
}
