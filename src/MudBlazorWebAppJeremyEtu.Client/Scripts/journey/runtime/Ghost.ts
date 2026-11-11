// Horizons 3.0 Flow V4 — ghost of the best Libre run and the record flag
// (ProgressionAgent). Rendering only; the trace codec is ../meta/GhostTrace.js
// and persistence is the MetaBridge's (it stores the trace of a new score record).
//
//   setupGhost(state, plan)   start(): plan = MetaBridge.ghostPlan(levelId, seed)
//                             { ghost | null, flagX | null, flag: 'best' | 'record' | null }
//   updateGhost(state, delta) every rendered frame (called from Network.updateRemotes)
//   disposeGhost(state)       scene change / dispose
//
// V6 (PerformanceAgent, ISS-040): the ghost is ONE mesh — the rider GLB's
// visible parts baked in their rest pose into a single BufferGeometry (position
// + baked-shade vertex colour), drawn with one unlit translucent material
// (FrontSide, so a transparent double-sided material does not split into two
// passes; depthWrite off; no shadows). It only follows x, y and the board angle
// of the trace, so no limb animation is lost. The flag (pole + pennant) is one
// merged geometry, one material. Ghost + flag = 2 draw calls (was ~32: 15 rider
// meshes × 2 double-sided transparent passes + 2 flag meshes).
// Recording: every Libre run fills state.ghostRecorder (x, y, board angle of the
// rendered rider at GHOST_INTERVAL of run time; typed arrays, no allocation).
import * as THREE from 'three/webgpu';
import { createGhostRecorder, resetGhostRecorder, recordGhost, ghostPoseAt } from '../meta/GhostTrace.ts';
import { terrainHeight } from './Track.ts';
import { announce } from './Feedback.ts';
import type { JourneyState } from './State.ts';
import type { Ghost, GhostPose } from '../meta/GhostTrace.ts';
import { bakeGhostRider, type GhostBake } from './ghostBake.ts';

export { bakeGhostRider, type GhostBake };

export interface GhostPlan {
    ghost?: Ghost | null;
    flagX?: number | null;
    flag?: string | null;
}
export interface GhostView {
    ghost: Ghost | null;
    rider: THREE.Group | null;
    flag: THREE.Group | null;
    flagX: number | null;
    flagKind: string | null;
    passed: boolean;
    pose: GhostPose;
}

export const GHOST_OPACITY = 0.34;
const GHOST_Z = 0.82; // just behind the rider (z 1)
const FLAG_Z = 0.35;
const RECORD_COLOR = '#ffd27a';
const BEST_COLOR = '#f4efe2';
const MAX_CATCH_UP = 8; // samples recorded per frame at most (after a hitch)

// The CPU arrays are baked once per template and shared (read-only) by every
// ghost geometry; each ghost still owns its BufferGeometry, so disposal stays
// per mesh (World.clearScene for the warm-up copy, disposeGhost for the ghost).
const bakes = new WeakMap<THREE.Object3D, GhostBake>();

function ghostMaterial(color: string, opacity: number, vertexColors: boolean) {
    const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        side: THREE.FrontSide,
        vertexColors,
    });
    material.forceSinglePass = true;
    material.userData['sharedJourneyAsset'] = false;
    return material;
}

function ghostRider(state: JourneyState): THREE.Group | null {
    const template = state.assets?.rider;
    if (!template) return null;
    let bake = bakes.get(template);
    if (!bake) {
        bake = bakeGhostRider(template);
        bakes.set(template, bake);
    }
    if (!bake.index.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(bake.position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(bake.color, 3));
    geometry.setIndex(new THREE.BufferAttribute(bake.index, 1));
    geometry.computeBoundingSphere?.();
    geometry.userData['sharedJourneyAsset'] = false;
    const mesh = new THREE.Mesh(geometry, ghostMaterial('#ffffff', GHOST_OPACITY, true));
    mesh.name = 'GhostRider';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 2;
    mesh.userData['ownedMaterial'] = true;
    const group = new THREE.Group();
    group.name = 'Ghost';
    group.add(mesh);
    group.scale.setScalar(state.rider?.scale.x ?? 1.35);
    group.visible = false;
    return group;
}

// Pole (0.07 × 3.2 × 0.07 box standing on y 0) + pennant (1.05 × 0.62 triangle
// at the top, facing the camera): one indexed geometry, one draw.
function flagGeometry() {
    const w = 0.035,
        top = 3.2;
    const px = 0.035,
        py = 3.18;
    const position = new Float32Array([
        -w,
        0,
        -w,
        w,
        0,
        -w,
        w,
        0,
        w,
        -w,
        0,
        w,
        -w,
        top,
        -w,
        w,
        top,
        -w,
        w,
        top,
        w,
        -w,
        top,
        w,
        px,
        py,
        0,
        px,
        py - 0.62,
        0,
        px + 1.05,
        py - 0.3,
        0,
    ]);
    const index = new Uint16Array([
        0,
        1,
        2,
        0,
        2,
        3, // bottom
        4,
        6,
        5,
        4,
        7,
        6, // top
        3,
        2,
        6,
        3,
        6,
        7, // +z
        1,
        0,
        4,
        1,
        4,
        5, // −z
        2,
        1,
        5,
        2,
        5,
        6, // +x
        0,
        3,
        7,
        0,
        7,
        4, // −x
        8,
        9,
        10, // pennant, counter-clockwise from +z
    ]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingSphere?.();
    geometry.userData['sharedJourneyAsset'] = false;
    return geometry;
}

function flagMarker(color: string) {
    const material = ghostMaterial(color, 0.9, false);
    const mesh = new THREE.Mesh(flagGeometry(), material);
    mesh.name = 'GhostFlag';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const group = new THREE.Group();
    group.add(mesh);
    group.userData['ghostMaterial'] = material;
    return group;
}

// V5 integration (TechnicalQa): the ghost's transparent rider materials and the
// flag material only exist from start(), after the level's pipeline warm-up, so
// the first record-seed run compiled them mid-run. One parked, hidden copy of
// each is created with the level scene (orchestrator prepareScene, after
// clearScene) and handed to Render.js's warm-up; it stays in the scene, so its
// RenderObjects keep the pipelines alive for the real ghost / flag (same
// material setup). World.clearScene disposes it with the other scene children.
const PARK_X = -10000;

export function prepareGhostWarmup(state: JourneyState) {
    state.ghostWarm = null;
    if (!state.scene) return null;
    const rider = ghostRider(state);
    const flag = flagMarker(RECORD_COLOR);
    const meshes: THREE.Group[] = [];
    for (const object of [rider, flag]) {
        if (!object) continue;
        object.position.set(PARK_X, -100, GHOST_Z);
        object.visible = false;
        // The warm-up frame only un-culls the root: children must draw off-screen too.
        object.traverse((child) => {
            child.frustumCulled = false;
        });
        state.scene.add(object);
        meshes.push(object);
    }
    state.ghostWarm = meshes;
    return meshes;
}

export function disposeGhost(state: JourneyState) {
    const view = state.ghostView;
    if (!view) return;
    for (const object of [view.rider, view.flag]) {
        if (!object) continue;
        object.parent?.remove(object);
        object.traverse((node) => {
            const child = node as THREE.Mesh;
            if (!child.isMesh) return;
            child.dispatchEvent?.({ type: 'dispose' });
            if (!Array.isArray(child.material)) child.material?.dispose?.();
            child.geometry?.dispose?.();
        });
    }
    state.ghostView = null;
}

// plan: see the header (null in Voyage / Zen: no recorder, no ghost, no flag).
export function setupGhost(state: JourneyState, plan: GhostPlan | null): GhostView | null {
    disposeGhost(state);
    if (state.mode !== 'libre' || !plan) {
        state.ghostRecorder = null;
        return null;
    }
    state.ghostRecorder = state.ghostRecorder ? resetGhostRecorder(state.ghostRecorder) : createGhostRecorder();
    const view: GhostView = {
        ghost: plan.ghost ?? null,
        rider: null,
        flag: null,
        flagX: null,
        flagKind: plan.flag ?? null,
        passed: false,
        pose: { x: 0, y: 0, angle: 0, done: false },
    };
    if (view.ghost && state.scene) {
        view.rider = ghostRider(state);
        if (view.rider) state.scene.add(view.rider);
    }
    if (typeof plan.flagX === 'number' && Number.isFinite(plan.flagX) && plan.flagX > 20 && state.scene) {
        view.flagX = plan.flagX;
        const flag = flagMarker(view.flagKind === 'record' ? RECORD_COLOR : BEST_COLOR);
        view.flag = flag;
        flag.position.set(plan.flagX, terrainHeight(state, plan.flagX) - 0.05, FLAG_Z);
        state.scene.add(flag);
    }
    state.ghostView = view;
    return view;
}

export function updateGhost(state: JourneyState, _delta: number) {
    const live = state.playing && !state.paused && !state.finished;
    recordRun(state, live);
    const view = state.ghostView;
    if (!view) return;
    if (view.flag && view.flagX !== null && !view.passed && live && state.x >= view.flagX) {
        view.passed = true;
        announce(
            state,
            view.flagKind === 'record' ? 'LE DRAPEAU DU RECORD EST DERRIÈRE TOI' : 'MEILLEURE DISTANCE DÉPASSÉE',
            1
        );
    }
    if (!view.rider || !view.ghost) return;
    if (!state.playing) {
        view.rider.visible = false;
        return;
    }
    const pose = ghostPoseAt(view.ghost, state.runSeconds ?? 0, view.pose);
    const rider = view.rider;
    rider.visible = !pose.done;
    if (pose.done) return;
    rider.position.set(pose.x, pose.y, GHOST_Z);
    rider.rotation.z = pose.angle;
}

function recordRun(state: JourneyState, live: boolean) {
    const recorder = state.ghostRecorder;
    if (!recorder || !live || !state.rider) return;
    const rider = state.rider;
    for (let i = 0; i < MAX_CATCH_UP; i++) {
        if (!recordGhost(recorder, state.runSeconds ?? 0, rider.position.x, rider.position.y, rider.rotation.z)) break;
    }
}
