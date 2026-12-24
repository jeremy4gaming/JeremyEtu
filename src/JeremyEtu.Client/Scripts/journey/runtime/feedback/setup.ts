// What the feedback adds to the scene, once for each level: the landing and pickup rings, the burst pool, the Flow
// ribbon, the front of the storm and the speed streaks. It also listens to the gameplay bus, which fires the bursts.
import * as THREE from 'three/webgpu';
import { isMesh } from '../../../shared/meshes.ts';
import { createBurstPool, createFlowRibbon, BURST } from '../../particles.ts';
import { vfxTier, VFX_CAPACITY, flowVisual, FLOW_WARM } from '../../vfx-rules.ts';
import { createStormFx, startEngulf, stormGust } from '../storm-fx.ts';
import type { JourneyState, JourneyLevel } from '../state.ts';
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

// --- Objects -----------------------------------------------------------
function createVfx(state: JourneyState) {
    const scene = state.scene;
    if (!scene) return;
    const pool = createBurstPool(THREE, VFX_CAPACITY.burst);
    const ribbon = createFlowRibbon(THREE, VFX_CAPACITY.ribbon);
    const storm = createStormFx(state, VFX_CAPACITY.stormStreaks);
    const streaks = createSpeedStreaks(state);
    scene.add(pool.mesh, ribbon.mesh);
    // render.ts warm-up keeps using these two names (storm body + dust streaks).
    state.stormWall = { wall: storm.body, streaks: storm.streaks };
    state.speedStreaks = streaks ? [streaks.mesh] : [];
    state.vfx = {
        pool,
        ribbon,
        storm,
        streaks,
        tier: vfxTier(state.performance.tier),
        motion: false,
        // Plain meshes whose pipelines createPipelineKeepers of world.ts holds warm.
        keeperMeshes: [pool.mesh, ribbon.mesh, storm.body, storm.overlay],
        flow: 0,
        flowLevel: 1,
        visual: flowVisual(1, 0, { ribbon: 0, width: 0, aura: 0, streakBoost: 0, trailWarm: 0 }),
        trailWarm: 0,
        warm: new THREE.Color(FLOW_WARM.r, FLOW_WARM.g, FLOW_WARM.b),
        lastLaunchT: state.lastLaunch.t,
        landingPending: false,
        chasmClock: 0,
        seed: 7,
        color: { r: 0, g: 0, b: 0 },
        stopListening: followRun(state),
    };
}

function createSpeedStreaks(state: JourneyState): SpeedStreaks | null {
    const asset = state.assets?.scenery.getObjectByName('WindStreak');
    const meshes: Mesh[] = [];
    asset?.traverse((object) => {
        if (isMesh(object)) meshes.push(object);
    });
    const [source] = meshes;
    if (!asset || !source) return null;
    // The mesh transform relative to the asset node (the old clones kept it).
    asset.updateMatrixWorld(true);
    const relative = new THREE.Matrix4().copy(asset.matrixWorld).invert().multiply(source.matrixWorld);
    const mesh = new THREE.InstancedMesh(source.geometry, source.material, VFX_CAPACITY.speedStreaks);
    mesh.name = 'JourneySpeedStreaks';
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.count = 1; // one parked zero-scale instance keeps the warm-up drawable
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceMatrix.array.fill(0);
    mesh.position.set(-100, -100, 0);
    state.scene?.add(mesh);
    return { mesh, relative: Float32Array.from(relative.elements) };
}

/** What happens in the run fires the bursts. */
const followRun = (state: JourneyState) =>
    state.events.listen((event) => {
        const { vfx } = state;
        if (!vfx) return;
        switch (event.type) {
            case 'landing':
                vfx.landingPending = true;
                break;
            case 'obstacle:clear':
                if (event.close) closeCallRock(state);
                break;
            case 'gap:clear':
                if (event.close) closeCallGap(state, event.gapId);
                break;
            case 'wipeout':
                debrisPuff(state, event.cause, 1);
                break;
            case 'obstacle:hit':
                // A fall has already thrown its own.
                if (state.wipeout === 0) debrisPuff(state, event.kind, 0.5);
                break;
            case 'flow:start':
                flowBurst(state);
                break;
            case 'storm:warn':
                stormGust(state, vfx.storm, vfx.pool, BURST.lift, event.level);
                break;
            case 'storm:caught':
                startEngulf(state, vfx.storm);
                break;
        }
    });

/** A new run: nothing is left of the last one. */
export function resetVfx(state: JourneyState) {
    const vfx = state.vfx;
    if (!vfx) return;
    vfx.pool.clear();
    vfx.ribbon.clear();
    vfx.flow = 0;
    vfx.landingPending = false;
    vfx.lastLaunchT = state.lastLaunch.t;
    vfx.storm.engulfT = -1;
    vfx.storm.warnLevel = 0;
    applyTrailWarmth(vfx, state, 0);
}
