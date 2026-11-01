// Objets de scène de la couche feedback, créés une fois par niveau : anneaux d'atterrissage et de
// collecte, pool de rafales, ruban Flow, front de tempête et traînées de vitesse, plus l'abonnement
// au bus de gameplay qui pilote les rafales.
import * as THREE from 'three/webgpu';
import { createBurstPool, createFlowRibbon, BURST } from '../../Particles.ts';
import { vfxTier, VFX_CAPACITY, flowVisual, FLOW_WARM } from '../../VfxRules.ts';
import { createStormFx, startEngulf, stormGust } from '../StormFx.ts';
import type { JourneyState, JourneyLevel } from '../State.ts';
import type { Mesh } from 'three/webgpu';
import type { SpeedStreaks } from './types.ts';
import { applyTrailWarmth } from './flow.ts';
import { closeCallGap, closeCallRock, debrisPuff, flowBurst } from './bursts.ts';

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
export function resetVfx(state: JourneyState) {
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
