// The ghost of the best run and its flag: what they cost, what they follow, what they leave behind.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three/webgpu';
import {
    createTrace,
    decodeGhost,
    encodeGhost,
    ghostPoseAt,
    recordPose,
} from '../../Scripts/journey/meta/ghost-trace.ts';
import { disposeGhost, prepareGhostWarmup, setupGhost, updateGhost } from '../../Scripts/journey/runtime/ghost.ts';
import { bakeGhostRider } from '../../Scripts/journey/runtime/ghost/bake.ts';
import type { GhostPlan } from '../../Scripts/journey/runtime/meta-bridge/ghosts.ts';
import { createState } from '../../Scripts/journey/runtime/state.ts';
import { terrainHeight } from '../../Scripts/journey/runtime/track.ts';
import { isMesh } from '../../Scripts/shared/meshes.ts';
import { required } from '../../Scripts/shared/required.ts';
import { readLevel } from './support/level-files.ts';
import { readModel } from './support/models.ts';

type PlainMesh = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;

const rider = await readModel('rider');
const level = await readLevel('aube-des-dunes');

/** A run under way in a scene, with the model of the rider when there is one. */
const riding = (model: THREE.Group | null = rider) =>
    Object.assign(createState(), {
        scene: new THREE.Scene(),
        rider: Object.assign(new THREE.Group(), { userData: {} }) as never,
        assets: model && ({ rider: model } as never),
        level,
        playing: true,
    });

/** A ghost that goes 12 m further each second, and turns. */
function ghostOf(seconds: number) {
    const trace = createTrace();
    for (let t = 0; t <= seconds; t += 1 / 60) recordPose(trace, t, 2 + 12 * t, Math.sin(t), t * 0.5);
    return required(decodeGhost(encodeGhost(trace, 7, 2 + 12 * seconds)), 'ghost');
}
const record = (seconds = 20): GhostPlan => ({ ghost: ghostOf(seconds), flag: 'record', flagX: 240 });

function meshesOf(root: THREE.Object3D | null | undefined) {
    const meshes: PlainMesh[] = [];
    root?.traverse((object) => {
        if (isMesh(object)) meshes.push(object as PlainMesh);
    });
    return meshes;
}
const onlyMesh = (root: THREE.Object3D | null | undefined) => {
    const [mesh, ...others] = meshesOf(root);
    assert.equal(others.length, 0, 'one mesh: one draw call');
    return required(mesh, 'mesh');
};
const triangles = (geometry: THREE.BufferGeometry) => required(geometry.index, 'index').count / 3;

void test('the rider is baked into one mesh: every part that shows, without the hand wing', () => {
    const wing = meshesOf(rider.getObjectByName('HandWing'));
    const worn = meshesOf(rider).filter((mesh) => !wing.includes(mesh));
    assert.ok(wing.length > 0 && worn.length > 10);
    const { position, color, index, parts } = bakeGhostRider(rider);
    const vertices = position.length / 3;
    assert.equal(parts, worn.length);
    assert.equal(
        vertices,
        worn.reduce((sum, { geometry }) => sum + geometry.getAttribute('position').count, 0)
    );
    assert.equal(
        index.length / 3,
        worn.reduce((sum, { geometry }) => sum + triangles(geometry), 0)
    );
    assert.ok(index.every((vertex) => vertex < vertices));
    assert.ok(color.every((value) => value > 0.2 && value <= 1));
    const size = new THREE.Box3().setFromArray(position).getSize(new THREE.Vector3());
    assert.ok(
        size.y > 1.2 && size.x > 1,
        `the arms are at the shoulders, the board under the feet: ${size.toArray().join()}`
    );
});

void test('each part is baked where it is, those at the back first, brighter where the light falls', () => {
    const model = new THREE.Group();
    const part = (z: number, facing: number) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, z, 1, 0, z, 0, 1, z], 3));
        geometry.setAttribute(
            'normal',
            new THREE.Float32BufferAttribute([0, 0, facing, 0, 0, facing, 0, 0, facing], 3)
        );
        return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#808080' }));
    };
    const arm = new THREE.Group();
    arm.position.set(0.25, 0.75, 0);
    arm.add(part(-0.5, -1));
    const hidden = part(0, 1);
    hidden.visible = false;
    const wing = new THREE.Group();
    wing.name = 'HandWing';
    wing.add(part(0, 1));
    model.add(part(0.5, 1), arm, hidden, wing);
    model.position.set(5, 5, 5);
    const { position, color, index, parts } = bakeGhostRider(model);
    assert.equal(parts, 2);
    assert.deepEqual(position.slice(0, 3), new Float32Array([0.25, 0.75, -0.5]));
    assert.deepEqual(position.slice(9, 12), new Float32Array([0, 0, 0.5]));
    assert.deepEqual([...index], [0, 1, 2, 3, 4, 5]);
    assert.ok(required(color[9], 'front') > required(color[0], 'back'));
});

void test('the ghost and its flag take two draw calls, and hide nothing', () => {
    const state = riding();
    setupGhost(state, record());
    updateGhost(state);
    const view = required(state.ghostView, 'view');
    assert.equal(view.rider?.visible, true);
    for (const { material, castShadow } of [onlyMesh(view.rider), onlyMesh(view.flag)]) {
        assert.deepEqual([material.transparent, material.depthWrite, castShadow], [true, false, false]);
        // Without it, three.js draws a translucent material twice.
        assert.ok(material.side === THREE.FrontSide && material.forceSinglePass);
    }
    assert.ok(onlyMesh(view.rider).material.opacity < 0.5);
});

void test('the flag stands on the ground at its distance, turned to the camera; passing it is said once', () => {
    const state = riding();
    setupGhost(state, { ghost: null, flag: 'best', flagX: 300 });
    const { rider: ghost, flag } = required(state.ghostView, 'view');
    assert.equal(ghost, null, 'no ghost on another terrain');
    assert.equal(flag?.position.x, 300);
    assert.ok(Math.abs(flag.position.y - terrainHeight(state, 300)) < 0.1);
    const { geometry } = onlyMesh(flag);
    const corners = geometry.getAttribute('position'),
        index = required(geometry.index, 'index');
    const [a, b, c] = [3, 2, 1].map((fromEnd) =>
        new THREE.Vector3().fromBufferAttribute(corners, index.getX(index.count - fromEnd))
    );
    const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
    assert.equal(normal.z, 1, 'the pennant faces the camera');

    state.x = 299;
    updateGhost(state);
    assert.equal(state.notice, null);
    state.x = 301;
    updateGhost(state);
    assert.equal(state.notice, 'MEILLEURE DISTANCE DÉPASSÉE');
    state.notice = null;
    updateGhost(state);
    assert.equal(state.notice, null);
});

void test('the ghost follows its trace behind the rider, and goes when it ends', () => {
    const state = riding();
    const plan = record(10);
    setupGhost(state, plan);
    const ghost = required(state.ghostView?.rider, 'ghost');
    state.runSeconds = 4.25;
    updateGhost(state);
    const pose = required(ghostPoseAt(required(plan.ghost, 'trace'), 4.25), 'pose');
    assert.deepEqual([ghost.position.x, ghost.position.y, ghost.rotation.z], [pose.x, pose.y, pose.angle]);
    assert.ok(ghost.position.z < 1, 'the rider is at 1');
    state.runSeconds = 60;
    updateGhost(state);
    assert.equal(ghost.visible, false);
    state.runSeconds = 1;
    updateGhost(state);
    assert.equal(ghost.visible, true);
    state.playing = false;
    updateGhost(state);
    assert.equal(ghost.visible, false);
});

void test('the run leaves its own trace, even after an image that took long', () => {
    const state = riding();
    setupGhost(state, { ghost: null, flag: 'best', flagX: 0 });
    assert.equal(state.ghostView?.flag, null, 'no flag at the start line');
    const trace = required(state.ghostTrace, 'trace');
    for (const seconds of [0, 0.5, 2]) {
        state.runSeconds = seconds;
        updateGhost(state);
    }
    const { count } = trace;
    assert.ok(count > 10, `${count} poses in two seconds`);
    state.paused = true;
    state.runSeconds = 4;
    updateGhost(state);
    assert.equal(trace.count, count, 'nothing is written during a pause');
    setupGhost(state, null);
    assert.deepEqual([state.ghostTrace, state.ghostView], [null, null], 'neither in Voyage nor in Zen');
});

void test('the copies of the warm-up have the shaders of the real ones, and stay when those go', () => {
    const state = riding();
    prepareGhostWarmup(state);
    setupGhost(state, record());
    const view = required(state.ghostView, 'view');
    const shader = ({ geometry, material }: PlainMesh) => [
        Object.keys(geometry.attributes),
        material.transparent,
        material.depthWrite,
        material.side,
        material.vertexColors,
        material.forceSinglePass,
    ];
    const warm = required(state.ghostWarm, 'warm');
    assert.equal(warm.length, 2);
    for (const [index, root] of [view.rider, view.flag].entries()) {
        const copy = required(warm[index], 'copy');
        assert.ok(!copy.visible && copy.position.x < -1000);
        assert.deepEqual(shader(onlyMesh(copy)), shader(onlyMesh(root)));
        assert.notEqual(onlyMesh(copy).geometry, onlyMesh(root).geometry, 'each frees its own');
    }

    const freed: string[] = [];
    for (const [name, root] of Object.entries({ ghost: view.rider, flag: view.flag, copy: warm[0] })) {
        const { geometry, material } = onlyMesh(root);
        for (const resource of [geometry, material]) resource.addEventListener('dispose', () => freed.push(name));
    }
    disposeGhost(state);
    disposeGhost(state);
    assert.deepEqual(freed, ['ghost', 'ghost', 'flag', 'flag']);
    assert.deepEqual([view.rider?.parent, view.flag?.parent, state.ghostView], [null, null, null]);
    assert.deepEqual(state.scene.children, warm);
});

void test('before the models are there, the flag still stands', () => {
    const state = riding(null);
    prepareGhostWarmup(state);
    setupGhost(state, record());
    assert.equal(state.ghostWarm?.length, 1);
    assert.equal(state.ghostView?.rider, null);
    assert.ok(state.ghostView.flag);
});
