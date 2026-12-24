// The ghost of the best run of Libre, and the flag at its distance. ../meta/ghost-trace.ts has the trace that it follows,
// ./meta-bridge/ghosts.ts keeps it from one visit to the next.
//
// The ghost is one mesh: the visible parts of the rider in their rest pose, with their shading in the colour of their
// vertices (./ghost/bake.ts), under a translucent material without light. It has the place and the angle of the board
// of the trace, no more. A translucent copy of the rider would take thirty draw calls; this one, and its flag, take two.
import * as THREE from 'three/webgpu';
import { createTrace, ghostPoseAt, recordPose } from '../meta/ghost-trace.ts';
import { isMesh } from '../../shared/meshes.ts';
import { announce } from './feedback.ts';
import { bakeGhostRider, type GhostBake } from './ghost/bake.ts';
import type { GhostPlan } from './meta-bridge/ghosts.ts';
import type { JourneyState } from './state.ts';
import { terrainHeight } from './track.ts';

export interface GhostView {
    plan: GhostPlan;
    rider: THREE.Group | null;
    /** Null when the distance is too short for one. */
    flag: THREE.Group | null;
    passed: boolean;
}

export const GHOST_OPACITY = 0.34;
/** Just behind the rider, who is at 1. */
const GHOST_Z = 0.82;
const FLAG_Z = 0.35;
const FLAG_FROM = 20;
const FLAG_COLORS = { record: '#ffd27a', best: '#f4efe2' };
const PASSED = { record: 'LE DRAPEAU DU RECORD EST DERRIÈRE TOI', best: 'MEILLEURE DISTANCE DÉPASSÉE' };

/** One for each model: every geometry of a ghost reads the same arrays. */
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
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(bake.position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(bake.color, 3));
    geometry.setIndex(new THREE.BufferAttribute(bake.index, 1));
    geometry.computeBoundingSphere();
    geometry.userData['sharedJourneyAsset'] = false;
    const mesh = new THREE.Mesh(geometry, ghostMaterial('#ffffff', GHOST_OPACITY, true));
    mesh.name = 'GhostRider';
    mesh.renderOrder = 2;
    mesh.userData['ownedMaterial'] = true;
    const group = new THREE.Group();
    group.name = 'Ghost';
    group.add(mesh);
    group.scale.setScalar(state.rider?.scale.x ?? 1.35);
    group.visible = false;
    return group;
}

/** A pole on the ground, and at its top a pennant that faces the camera: one geometry, one draw call. */
function flagGeometry() {
    const w = 0.035,
        top = 3.2,
        knot = 3.18;
    const corners = [
        [-w, 0, -w],
        [w, 0, -w],
        [w, 0, w],
        [-w, 0, w],
        [-w, top, -w],
        [w, top, -w],
        [w, top, w],
        [-w, top, w],
        [w, knot, 0],
        [w, knot - 0.62, 0],
        [w + 1.05, knot - 0.3, 0],
    ];
    const faces = [
        [0, 1, 2, 0, 2, 3], // bottom
        [4, 6, 5, 4, 7, 6], // top
        [3, 2, 6, 3, 6, 7], // towards the camera
        [1, 0, 4, 1, 4, 5], // away from it
        [2, 1, 5, 2, 5, 6], // right
        [0, 3, 7, 0, 7, 4], // left
        [8, 9, 10], // pennant
    ];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
    geometry.setIndex(faces.flat());
    geometry.computeBoundingSphere();
    geometry.userData['sharedJourneyAsset'] = false;
    return geometry;
}

function flagMarker(color: string) {
    const mesh = new THREE.Mesh(flagGeometry(), ghostMaterial(color, 0.9, false));
    mesh.name = 'GhostFlag';
    const group = new THREE.Group();
    group.add(mesh);
    return group;
}

const PARK_X = -10000;

/**
 * A hidden copy of each, for the warm-up of the level: their shaders would otherwise be built in the middle of the first
 * run that has a ghost. They stay in the scene, which keeps those shaders alive, and leave with it.
 */
export function prepareGhostWarmup(state: JourneyState) {
    const { scene } = state;
    if (!scene) return;
    const copies = [ghostRider(state), flagMarker(FLAG_COLORS.record)].filter((copy) => copy !== null);
    for (const copy of copies) {
        copy.position.set(PARK_X, -100, GHOST_Z);
        copy.visible = false;
        // The warm-up only shows the group: what is in it has to be drawn out of sight too.
        copy.traverse((child) => {
            child.frustumCulled = false;
        });
        scene.add(copy);
    }
    state.ghostWarm = copies;
}

export function disposeGhost(state: JourneyState) {
    const view = state.ghostView;
    state.ghostView = null;
    for (const object of [view?.rider, view?.flag]) {
        object?.removeFromParent();
        object?.traverse((child) => {
            if (!isMesh(child)) return;
            child.dispatchEvent({ type: 'dispose' });
            if (!Array.isArray(child.material)) child.material.dispose();
            child.geometry.dispose();
        });
    }
}

/** At the start of a run. Without a plan (Voyage, Zen), nothing is shown and no trace is kept. */
export function setupGhost(state: JourneyState, plan: GhostPlan | null) {
    disposeGhost(state);
    state.ghostTrace = plan && createTrace();
    if (!plan || !state.scene) return;
    const { flagX } = plan;
    const rider = plan.ghost && ghostRider(state);
    if (rider) state.scene.add(rider);
    const flag = flagX > FLAG_FROM ? flagMarker(FLAG_COLORS[plan.flag]) : null;
    if (flag) {
        flag.position.set(flagX, terrainHeight(state, flagX) - 0.05, FLAG_Z);
        state.scene.add(flag);
    }
    state.ghostView = { plan, rider, flag, passed: false };
}

/** For every image. */
export function updateGhost(state: JourneyState) {
    const { ghostView: view, playing } = state;
    if (playing && !state.paused && !state.finished) {
        recordRun(state);
        if (view?.flag && !view.passed && state.x >= view.plan.flagX) {
            view.passed = true;
            announce(state, PASSED[view.plan.flag], 1);
        }
    }
    if (!view?.rider || !view.plan.ghost) return;
    const pose = playing ? ghostPoseAt(view.plan.ghost, state.runSeconds) : null;
    view.rider.visible = pose !== null;
    if (!pose) return;
    view.rider.position.set(pose.x, pose.y, GHOST_Z);
    view.rider.rotation.z = pose.angle;
}

function recordRun({ ghostTrace, rider, runSeconds }: JourneyState) {
    if (!ghostTrace || !rider) return;
    const { position, rotation } = rider;
    // Several samples are due after an image that took long.
    let due = true;
    while (due) due = recordPose(ghostTrace, runSeconds, position.x, position.y, rotation.z);
}
