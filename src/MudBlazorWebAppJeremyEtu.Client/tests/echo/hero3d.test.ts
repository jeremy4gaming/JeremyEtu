import test from 'node:test';
import assert from 'node:assert/strict';
import type { HeroFrame } from '../../Scripts/echo/game/Hero3D.ts';
import { solveTwoBone, curve, punchEnvelope, createHero3D, HERO_HEIGHT } from '../../Scripts/echo/game/Hero3D.ts';

const forward = (a1: number, a2: number, l1: number, l2: number) => [l1 * Math.sin(a1) + l2 * Math.sin(a1 + a2), -(l1 * Math.cos(a1) + l2 * Math.cos(a1 + a2))];
const frame = (extra: HeroFrame = {}): HeroFrame => ({ grounded: true, vx: 0, vy: 0, facing: 1, wall: 0, wallRun: false, wallDir: 0, gliding: false, pounding: false, attack: -1, attackKind: 'light', charge: 0, landing: 0, hurt: 0, time: 0, ...extra });

test('two-bone IK reaches reachable targets with the knee in front', () => {
    const out = new Float32Array(2);
    for (const [dx, dy] of [[0, -0.4], [0.15, -0.3], [-0.2, -0.25], [0.3, -0.1]]) {
        solveTwoBone(dx, dy, 0.22, 0.22, 1, out);
        const [x, y] = forward(out[0], out[1], 0.22, 0.22);
        assert.ok(Math.abs(x - dx) < 1e-4 && Math.abs(y - dy) < 1e-4, `${dx},${dy} -> ${x},${y}`);
        assert.ok(out[1] <= 0, 'knee bends forward (lower leg swings back)');
    }
    solveTwoBone(0, -0.3, 0.22, 0.22, -1, out);
    assert.ok(out[1] >= 0, 'elbow bend flips the lower-bone rotation');
});

test('two-bone IK clamps unreachable and degenerate targets without NaN', () => {
    const out = new Float32Array(2);
    for (const [dx, dy] of [[0, -2], [0, 0], [3, 3], [0.0001, -0.0001]]) {
        solveTwoBone(dx, dy, 0.22, 0.22, 1, out);
        assert.ok(Number.isFinite(out[0]) && Number.isFinite(out[1]));
    }
    solveTwoBone(0, -2, 0.22, 0.22, 1, out);
    assert.ok(Math.abs(out[0]) < 0.05 && Math.abs(out[1]) < 0.05, 'a far target fully straightens the limb');
});

test('keyframe curve is continuous and clamps at both ends', () => {
    const keys = [0, 0, 1, 2, 2, 1];
    assert.equal(curve(keys, -1), 0);
    assert.equal(curve(keys, 5), 1);
    assert.equal(curve(keys, 1), 2);
    let previous = curve(keys, 0);
    for (let t = 0.01; t <= 2; t += 0.01) { const v = curve(keys, t); assert.ok(Math.abs(v - previous) < 0.1); previous = v; }
});

test('punch envelopes follow the sim windows and start/end without a pop', () => {
    const env = { e: 0, w: 0, lunge: 0 };
    punchEnvelope('light', 0, 0, env); assert.equal(env.w, 0);
    for (const t of [0.055, 0.1, 0.2]) { punchEnvelope('light', t, 0, env); assert.ok(env.e >= 0.75, `light extended at ${t}`); }
    punchEnvelope('light', 0.34, 0, env); assert.ok(Math.abs(env.e) < 1e-6 && env.w === 0);
    for (const t of [0.08, 0.1, 0.3]) { punchEnvelope('heavy', t, 1, env); assert.ok(env.e >= 1.1 - 1e-6, `heavy at ${t}`); }
    punchEnvelope('heavy', 0.3, 1, env); assert.ok(env.e > 1 && (env.w as number) === 1);
    punchEnvelope('heavy', 0, 1, env); assert.equal(env.w, 1, 'a charged heavy punch starts fully wound');
    punchEnvelope('heavy', 0, 0, env); assert.equal(env.w, 0, 'an uncharged one blends in');
    punchEnvelope('heavy', 0.52, 1, env); assert.equal(env.w, 0);
});

test('hero builds within budget and survives every state, restart and bad input', () => {
    const hero = createHero3D();
    assert.ok(hero.triangles <= 8000, `triangles ${hero.triangles}`);
    assert.equal(HERO_HEIGHT, 1.8);
    const states: HeroFrame[] = [frame(), frame({ vx: 10, facing: -1 }), frame({ grounded: false, vy: 12 }), frame({ grounded: false, vy: -20 }), frame({ grounded: false, gliding: true, vy: -2, vx: 5 }),
        frame({ grounded: false, wall: 1, wallRun: true, wallDir: 1, vy: 9 }), frame({ grounded: false, pounding: true, vy: -26 }), frame({ attack: 0.1 }), frame({ attack: 0.2, attackKind: 'heavy', charge: 1 }),
        frame({ charge: 1 }), frame({ landing: 1 }), frame({ hurt: 1 }), frame({ time: 0 }), {}, { vx: Number.NaN, landing: undefined, facing: 0 }];
    const hand = hero.root.position.clone();
    let time = 0;
    for (let round = 0; round < 3; round++) for (const state of states) for (let i = 0; i < 20; i++) {
        time += 1 / 60; hero.update({ ...state, time: state.time === 0 && round === 1 ? 0 : time }, i === 3 ? 10 : 1 / 60);
        hero.handWorld(hand);
        assert.ok(Number.isFinite(hand.x + hand.y + hand.z), 'hand position stays finite');
    }
    hero.root.traverse(o => {
        assert.ok(Number.isFinite(o.position.x + o.position.y + o.position.z + o.rotation.x + o.rotation.y + o.rotation.z), o.name);
        assert.ok(o.scale.x > 0 && o.scale.y > 0 && o.scale.z > 0, `${o.name} scale stays positive`);
    });
    assert.ok(hero.root.scale.x === 1 && hero.root.scale.y === 1 && hero.root.scale.z === 1, 'root scale is left to the caller');
    hero.dispose(); hero.dispose();
});

test('reduced motion removes sway and blinking but keeps pose changes', () => {
    const calm = createHero3D({ reduced: true }), lively = createHero3D();
    const read = (hero: ReturnType<typeof createHero3D>) => hero.bones.chest.rotation.y + hero.bones.pelvis.rotation.z + hero.bones.lidP.scale.y;
    const samples: number[] = [];
    for (let i = 0; i < 400; i++) { calm.update(frame({ time: i / 60 }), 1 / 60); samples.push(read(calm)); }
    assert.ok(Math.max(...samples) - Math.min(...samples) < 1e-6, 'idle is perfectly still when reduced');
    for (let i = 0; i < 400; i++) lively.update(frame({ time: i / 60 }), 1 / 60);
    const before = read(calm);
    for (let i = 0; i < 40; i++) calm.update(frame({ vx: 10, time: i / 60 }), 1 / 60);
    assert.ok(Math.abs(read(calm) - before) > 0.01 || Math.abs(calm.bones.pelvis.rotation.z) > 0.1, 'a run still changes the pose');
    calm.dispose(); lively.dispose();
});
