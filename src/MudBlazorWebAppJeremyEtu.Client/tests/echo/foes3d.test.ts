import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { Foe3DHandle, Foe3DInput } from '../../Scripts/echo/game/Foes3D.ts';
import { FOE_BOXES, FOE3D_KINDS, createFoe3D, createShot3D, countTriangles, damp, flashLevel, blinkAmount, yawFor, windUp, gardienPose, disposeFoes3DCache, foes3DCacheSize } from '../../Scripts/echo/game/Foes3D.ts';

const shotAt = (x: number, y: number, vx: number, vy: number) => ({ x, y, vx, vy });
const foeData = (extra: Partial<Foe3DInput> = {}) => ({ facing: 1, alive: true, phase: 'idle', telegraph: 0, exposed: 0, guardAt: -1, hurtAt: -1, hp: 5, maxHp: 5, clock: 0, x: 3, y: 0, ...extra });

// Vertex-accurate bounds of the creature's body (effect meshes such as glows and sparks are excluded).
function bodyBounds(root: THREE.Object3D) {
    const box = new THREE.Box3(); const point = new THREE.Vector3(); root.updateMatrixWorld(true);
    root.traverse(child => {
        const object = child as THREE.Mesh;
        if (!object.isMesh || object.userData.fx) return;
        const position = object.geometry.attributes.position;
        for (let i = 0; i < position.count; i++) box.expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld));
    });
    return box;
}
function settle(rig: Foe3DHandle, foe: Foe3DInput, frames = 30, start = 0) { for (let i = 0; i < frames; i++) rig.update(foe, { time: start + i / 60 }, 1 / 60); }

test('the foe boxes match the simulation data', () => {
    assert.deepEqual(Object.keys(FOE_BOXES), ['ronceur', 'carapace', 'tireur', 'luciole', 'gardien']);
    assert.deepEqual({ ...FOE_BOXES.ronceur }, { w: 0.88, h: 1.35 });
    assert.deepEqual({ ...FOE_BOXES.gardien }, { w: 2.4, h: 3.1 });
    assert.ok(Object.isFrozen(FOE_BOXES));
});

test('pure helpers: flashes, blink, yaw, wind-up and golem poses', () => {
    assert.equal(flashLevel(1, -1), 0);
    assert.equal(flashLevel(1, 1, 0.15), 1);
    assert.ok(Math.abs(flashLevel(1.075, 1, 0.15) - 0.5) < 1e-9);
    assert.equal(flashLevel(1.2, 1, 0.15), 0);
    assert.equal(flashLevel(0.9, 1, 0.15), 0);
    for (let t = 0; t < 20; t += 0.013) { const blink = blinkAmount(t, 2); assert.ok(blink >= 0 && blink <= 1.000001); }
    assert.equal(blinkAmount(1, 0), 0);
    assert.ok(blinkAmount(3.5, 0) > 0.9);
    assert.equal(yawFor(-1, 0.7), -0.7);
    assert.equal(yawFor(1, 0.7), 0.7);
    assert.equal(windUp(0.6, 0.6), 0);
    assert.equal(windUp(0, 0.6), 1);
    assert.equal(windUp(1, 0), 0);
    assert.ok(damp(0, 1, 10, 1 / 60) > 0 && damp(0, 1, 10, 1 / 60) < 1);
    assert.equal(damp(0, 1, 10, 0), 0);
    // The wind-up is unmistakable (arms up, eyes blazing) and the stun is slumped with eyes shut.
    assert.ok(gardienPose('telegraph').armUp === 1 && gardienPose('telegraph').eyes > gardienPose('walk').eyes);
    assert.ok(gardienPose('slam').armDown === 1 && gardienPose('slam').armUp === 0);
    assert.ok(gardienPose('stun').closed === 1 && gardienPose('stun').drop < 0 && gardienPose('stun').limp === 1);
    assert.ok(gardienPose('idle').eyes < gardienPose('walk').eyes);
    assert.ok(gardienPose('walk', true).eyes > gardienPose('walk').eyes);
    assert.equal(gardienPose('nonsense'), gardienPose('idle'));
});

test('every foe fits its box, stands on y=0 and stays within the triangle budget', () => {
    for (const kind of FOE3D_KINDS) {
        const rig = createFoe3D(kind); const box = FOE_BOXES[kind as keyof typeof FOE_BOXES];
        settle(rig, foeData(), 40);
        const bounds = bodyBounds(rig.root);
        const slack = 1.12;
        assert.ok(bounds.max.x <= box.w / 2 * slack && bounds.min.x >= -box.w / 2 * slack, `${kind} width ${bounds.min.x}..${bounds.max.x}`);
        assert.ok(bounds.max.y <= box.h * 1.08, `${kind} height ${bounds.max.y}`);
        assert.ok(bounds.min.y >= -0.05, `${kind} sinks below the ground (${bounds.min.y})`);
        if (kind !== 'luciole') assert.ok(bounds.min.y <= 0.02, `${kind} floats (${bounds.min.y})`);
        else assert.ok(bounds.min.y <= box.h * 0.12, 'the luciole hovers near the bottom of its box');
        assert.ok(countTriangles(rig.root) <= 6000, `${kind} uses ${countTriangles(rig.root)} triangles`);
        rig.dispose();
    }
});

test('every state animates without producing invalid transforms', () => {
    const states = [
        foeData(), foeData({ facing: -1 }), foeData({ hurtAt: 0.5 }), foeData({ guardAt: 0.5 }), foeData({ exposed: 1.5 }), foeData({ alive: false }),
        foeData({ telegraph: 0.3 }), foeData({ phase: 'walk' }), foeData({ phase: 'telegraph' }), foeData({ phase: 'slam' }), foeData({ phase: 'stun' }), foeData({ phase: 'walk', hp: 1 })
    ];
    for (const kind of FOE3D_KINDS) for (const reduced of [false, true]) {
        const rig = createFoe3D(kind); rig.reduced = reduced;
        for (const foe of states) {
            for (let i = 0; i < 20; i++) { foe.x += 0.04; rig.update(foe, { time: 0.4 + i / 60 }, 1 / 60); }
            rig.root.updateMatrixWorld(true);
            rig.root.traverse(object => {
                for (const value of [...object.position.toArray(), ...object.rotation.toArray().slice(0, 3), ...object.scale.toArray()]) assert.ok(Number.isFinite(value), `${kind}: ${object.name || object.type} has a non-finite transform`);
            });
        }
        rig.dispose();
    }
});

test('a shooter telegraphs with a visible wind-up and recoils when it fires', () => {
    const rig = createFoe3D('tireur'); const foe = foeData({ facing: -1 });
    settle(rig, foe, 30); const calm = bodyBounds(rig.root);
    foe.telegraph = 0.6; rig.update(foe, { time: 1 }, 1 / 60);
    for (let i = 0; i < 30; i++) { foe.telegraph = Math.max(0.01, 0.6 - i / 60); rig.update(foe, { time: 1 + i / 60 }, 1 / 60); }
    const charged = bodyBounds(rig.root);
    assert.ok(charged.getSize(new THREE.Vector3()).y > calm.getSize(new THREE.Vector3()).y + 0.04, 'the bulb inflates during the wind-up');
    assert.ok(rig.root.userData.wind > 0.4);
    foe.telegraph = 0; rig.update(foe, { time: 2 }, 1 / 60);
    assert.ok(rig.root.userData.wind === 0);
    rig.dispose();
});

test('reduced motion keeps idle creatures still', () => {
    const matrices = (rig: Foe3DHandle) => { const list: number[] = []; rig.root.updateMatrixWorld(true); rig.root.traverse(object => list.push(...object.matrixWorld.elements)); return list; };
    for (const kind of FOE3D_KINDS) {
        const rig = createFoe3D(kind); rig.reduced = true; const foe = foeData();
        settle(rig, foe, 240); const before = matrices(rig);
        settle(rig, foe, 47, 5); const after = matrices(rig);
        before.forEach((value, index) => assert.ok(Math.abs(value - after[index]) < 1e-3, `${kind} still moves while idle (element ${index})`));
        rig.dispose();
    }
    // The same creatures do breathe and sway when motion is allowed.
    const rig = createFoe3D('ronceur'); const foe = foeData(); settle(rig, foe, 60); rig.root.updateMatrixWorld(true);
    const first = rig.root.children[0].children[0].scale.y; settle(rig, foe, 20, 1); assert.notEqual(rig.root.children[0].children[0].scale.y, first); rig.dispose();
});

test('shared geometry is reference counted and the cache can be flushed', () => {
    disposeFoes3DCache(); assert.equal(foes3DCacheSize(), 0);
    const a = createFoe3D('ronceur'); const b = createFoe3D('ronceur'); const c = createFoe3D('luciole');
    assert.equal(foes3DCacheSize(), 2);
    let freed = 0; a.root.traverse(child => { const object = child as THREE.Mesh; if (object.isMesh) object.geometry.addEventListener('dispose', () => { freed++; }); });
    a.dispose(); a.dispose();
    assert.equal(freed, 0, 'the geometry is still used by the second instance');
    assert.equal(foes3DCacheSize(), 2);
    b.dispose();
    assert.ok(freed > 0, 'the last user releases the geometry');
    assert.equal(foes3DCacheSize(), 1);
    assert.equal(a.root.parent, null);
    a.update(foeData(), { time: 0 }, 1 / 60); // a disposed rig ignores updates
    c.dispose(); assert.equal(foes3DCacheSize(), 0);
    const d = createFoe3D('gardien'); disposeFoes3DCache(); assert.equal(foes3DCacheSize(), 0); d.dispose();
});

test('shots: the seed is a small spinning thorn, the wave a low crescent mirrored by travel direction', () => {
    const seed = createShot3D('seed'); const wave = createShot3D('wave');
    seed.update(shotAt(0, 1, 7.5, 0), { time: 0 }, 1 / 60); wave.update(shotAt(0, 0.35, 9, 0), { time: 0 }, 1 / 60);
    assert.equal(wave.root.rotation.y, 0);
    const first = seed.root.children[0].rotation.z; seed.update(shotAt(0, 1, -7.5, 0), { time: 0.1 }, 1 / 60);
    assert.notEqual(seed.root.children[0].rotation.z, first, 'the seed spins');
    assert.equal(seed.root.rotation.y, Math.PI);
    wave.update(shotAt(0, 0.35, -9, 0), { time: 0.1 }, 1 / 60); assert.equal(wave.root.rotation.y, Math.PI);
    wave.root.rotation.y = 0; const w = bodyBounds(wave.root).getSize(new THREE.Vector3());
    assert.ok(w.x > 0.95 && w.x < 1.25 && w.y > 0.65 && w.y < 0.95, `wave size ${w.x} x ${w.y}`);
    const s = bodyBounds(seed.root).getSize(new THREE.Vector3());
    assert.ok(s.x > 0.36 && s.x < 0.48, `seed size ${s.x}`);
    assert.ok(countTriangles(seed.root) < 3000 && countTriangles(wave.root) < 3000);
    seed.reduced = true; seed.update(shotAt(0, 1, 7, 0), { time: 0.2 }, 1);
    assert.ok(seed.root.children[0].rotation.x === 0 && Math.abs(seed.root.children[0].rotation.z) === 0, 'reduced motion stops the spin');
    seed.dispose(); seed.dispose(); wave.dispose();
    assert.equal(foes3DCacheSize(), 0);
});
