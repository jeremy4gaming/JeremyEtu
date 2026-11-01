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
export interface GhostBake {
    position: Float32Array;
    color: Float32Array;
    index: Uint16Array | Uint32Array;
    parts: number;
}

export const GHOST_OPACITY = 0.34;
const GHOST_Z = 0.82; // just behind the rider (z 1)
const FLAG_Z = 0.35;
const GHOST_COLOR = '#c6eff7';
const RECORD_COLOR = '#ffd27a';
const BEST_COLOR = '#f4efe2';
const MAX_CATCH_UP = 8; // samples recorded per frame at most (after a hitch)
// Parts left out of the bake: the hand wing is hidden unless gliding.
const SKIPPED_PARTS = new Set(['HandWing']);
// Baked light (rider-local; the ghost only turns about z, the camera looks down −z).
const LIGHT = (() => {
    const l = [0.35, 0.8, 0.5],
        n = Math.hypot(...l);
    return l.map((v) => v / n);
})();
const SHADE_MIN = 0.62; // shade = SHADE_MIN + (1 − SHADE_MIN)·max(0, n·L)

// ---------------------------------------------------------------- bake (once per rider template)
function multiply4(a: number[], b: number[], out: number[]) {
    for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
            out[c * 4 + r] =
                a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
    }
    return out;
}

// Inverse of an affine column-major 4×4 (the template root's world matrix).
function invertAffine(m: number[]): number[] {
    const [a, b, c, , d, e, f, , g, h, i] = m;
    const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
    if (!det) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const k = 1 / det;
    const r = [
        (e * i - f * h) * k,
        (c * h - b * i) * k,
        (b * f - c * e) * k,
        0,
        (f * g - d * i) * k,
        (a * i - c * g) * k,
        (c * d - a * f) * k,
        0,
        (d * h - e * g) * k,
        (b * g - a * h) * k,
        (a * e - b * d) * k,
        0,
        0,
        0,
        0,
        1,
    ];
    const [tx, ty, tz] = [m[12], m[13], m[14]];
    r[12] = -(r[0] * tx + r[4] * ty + r[8] * tz);
    r[13] = -(r[1] * tx + r[5] * ty + r[9] * tz);
    r[14] = -(r[2] * tx + r[6] * ty + r[10] * tz);
    return r;
}

function visibleParts(object: THREE.Object3D, out: THREE.Mesh[]) {
    if (!object.visible || SKIPPED_PARTS.has(object.name) || SKIPPED_PARTS.has(object.userData?.name)) return out;
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry?.getAttribute?.('position')) out.push(mesh);
    for (const child of object.children) visibleParts(child, out);
    return out;
}

// Rider template → { position: Float32Array, color: Float32Array, index, parts }.
// Every visible mesh in the template's rest pose, relative to the template root,
// ordered back to front (translucent overlaps blend in depth order with
// depthWrite off); colour = ghost tint × part lightness × baked lambert.
export function bakeGhostRider(template: THREE.Object3D, tint = GHOST_COLOR): GhostBake {
    template.updateMatrixWorld(true);
    const toRoot = invertAffine(template.matrixWorld.elements);
    const tintColor = new THREE.Color(tint);
    const parts = visibleParts(template, [])
        .map((mesh) => bakePartTransform(mesh, toRoot))
        .sort((a, b) => a.depth - b.depth);
    const { vertices, indices } = bakeSize(parts);
    const bake: GhostBake = {
        position: new Float32Array(vertices * 3),
        color: new Float32Array(vertices * 3),
        index: vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
        parts: parts.length,
    };
    let v = 0,
        n = 0;
    for (const { mesh, matrix } of parts) {
        const geometry = mesh.geometry;
        const source = geometry.getAttribute('position');
        bakePartVertices(bake, mesh, matrix, tintColor, v);
        n = bakePartIndices(bake.index, geometry, n, v);
        v += source.count;
    }
    return bake;
}

type BakePart = { mesh: THREE.Mesh; matrix: number[]; depth: number };

// Profondeur moyenne le long de l'axe de vue du gabarit (pose de repos), pour l'ordre arrière → avant.
function bakePartTransform(mesh: THREE.Mesh, toRoot: number[]): BakePart {
    const matrix = multiply4(toRoot, mesh.matrixWorld.elements, new Array(16));
    const position = mesh.geometry.getAttribute('position');
    let z = 0;
    for (let i = 0; i < position.count; i++)
        z += matrix[2] * position.getX(i) + matrix[6] * position.getY(i) + matrix[10] * position.getZ(i) + matrix[14];
    return { mesh, matrix, depth: position.count ? z / position.count : 0 };
}

function bakeSize(parts: BakePart[]) {
    let vertices = 0,
        indices = 0;
    for (const { mesh } of parts) {
        const count = mesh.geometry.getAttribute('position').count;
        vertices += count;
        indices += mesh.geometry.index ? mesh.geometry.index.count : count;
    }
    return { vertices, indices };
}

// Part lightness keeps coat / face / board apart without textures.
function partLightness(mesh: THREE.Mesh) {
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const c = (material as THREE.MeshStandardMaterial | undefined)?.color;
    const lum = c ? 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b : 0.25;
    return 0.74 + 0.36 * Math.min(1, Math.sqrt(Math.max(0, lum)));
}

// Positions et couleurs teintées et éclairées (cuites) d'une partie, à partir du sommet `v`.
function bakePartVertices(bake: GhostBake, mesh: THREE.Mesh, m: number[], tintColor: THREE.Color, v: number) {
    const geometry = mesh.geometry;
    const source = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const light = partLightness(mesh);
    // Normal matrix: the upper 3×3 is rotation × axis scale S in the GLB rig,
    // so its inverse-transpose is M·S⁻² (then normalised).
    const sx2 = m[0] * m[0] + m[1] * m[1] + m[2] * m[2] || 1;
    const sy2 = m[4] * m[4] + m[5] * m[5] + m[6] * m[6] || 1;
    const sz2 = m[8] * m[8] + m[9] * m[9] + m[10] * m[10] || 1;
    for (let i = 0; i < source.count; i++) {
        const x = source.getX(i),
            y = source.getY(i),
            z = source.getZ(i);
        bake.position[(v + i) * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
        bake.position[(v + i) * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        bake.position[(v + i) * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        let shade = 1;
        if (normals) {
            const ax = normals.getX(i) / sx2,
                ay = normals.getY(i) / sy2,
                az = normals.getZ(i) / sz2;
            const nx = m[0] * ax + m[4] * ay + m[8] * az,
                ny = m[1] * ax + m[5] * ay + m[9] * az,
                nz = m[2] * ax + m[6] * ay + m[10] * az;
            const len = Math.hypot(nx, ny, nz) || 1;
            shade = SHADE_MIN + (1 - SHADE_MIN) * Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / len);
        }
        const k = light * shade;
        bake.color[(v + i) * 3] = Math.min(1, tintColor.r * k);
        bake.color[(v + i) * 3 + 1] = Math.min(1, tintColor.g * k);
        bake.color[(v + i) * 3 + 2] = Math.min(1, tintColor.b * k);
    }
}

// Indices d'une partie, rebasés sur le sommet `v` ; renvoie le prochain emplacement d'index.
function bakePartIndices(index: GhostBake['index'], geometry: THREE.BufferGeometry, n: number, v: number) {
    if (geometry.index) {
        const src = geometry.index;
        for (let i = 0; i < src.count; i++) index[n + i] = src.getX(i) + v;
        return n + src.count;
    }
    const count = geometry.getAttribute('position').count;
    for (let i = 0; i < count; i++) index[n + i] = v + i;
    return n + count;
}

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
    material.userData.sharedJourneyAsset = false;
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
    geometry.userData.sharedJourneyAsset = false;
    const mesh = new THREE.Mesh(geometry, ghostMaterial('#ffffff', GHOST_OPACITY, true));
    mesh.name = 'GhostRider';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 2;
    mesh.userData.ownedMaterial = true;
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
    geometry.userData.sharedJourneyAsset = false;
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
    group.userData.ghostMaterial = material;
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

export function updateGhost(state: JourneyState, delta: number) {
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
