// Echo v2, étape 2 (3D) : caméra, zone morte du stick et salle d'essai.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRig, moveBasis, updateRig, wrap } from '../../Scripts/echo2/Camera.ts';
import { radial } from '../../Scripts/echo2/Input.ts';
import { buildRoom, type Room } from '../../Scripts/echo2/Room.ts';
import { createState, IDLE, step } from '../../Scripts/echo2/Sim.ts';
import { DEFAULT_TUNING, readTuning, TUNING_FIELDS } from '../../Scripts/echo2/Tuning.ts';
import { flatRoom, intent, run, T } from './helpers.ts';

void test('caméra : le stick avant va là où elle regarde ; elle revient derrière Brin, pas quand il vient vers elle', () => {
    const s = createState(flatRoom());
    const rig = createRig(s, DEFAULT_TUNING);
    const b = moveBasis(rig);
    assert.ok(Math.abs(b.forwardX - 1) < 1e-9 && Math.abs(b.forwardZ) < 1e-9);
    assert.ok(Math.abs(b.rightX) < 1e-9 && Math.abs(b.rightZ - 1) < 1e-9);
    const idle = { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false };
    s.vz = DEFAULT_TUNING.runSpeed;
    s.yaw = 0;
    for (let i = 0; i < 300; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - Math.PI)) < 0.15, `caméra ${rig.yaw}`);
    s.vz = -DEFAULT_TUNING.runSpeed;
    s.yaw = Math.PI;
    const before = rig.yaw;
    for (let i = 0; i < 120; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - before)) < 0.1);
});

void test('caméra libre quand le joueur la tourne, puis retour derrière Brin après le délai', () => {
    const s = createState(flatRoom());
    const rig = createRig(s, DEFAULT_TUNING);
    const idle = { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false };
    updateRig(rig, s, { ...idle, mouseX: 90 / DEFAULT_TUNING.camMouse }, DEFAULT_TUNING, 1 / 60);
    const turned = rig.yaw;
    s.vx = DEFAULT_TUNING.runSpeed;
    for (let i = 0; i < Math.floor(DEFAULT_TUNING.camReturnDelay * 60 * 0.9); i += 1)
        updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - turned)) < 1e-9, 'libre pendant le délai');
    for (let i = 0; i < 240; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - (s.yaw + Math.PI))) < 0.02);
});

void test('caméra : sa hauteur suit le sol, pas un saut sur place', () => {
    const s = createState(flatRoom());
    const rig = createRig(s, DEFAULT_TUNING);
    const idle = { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false };
    const y0 = rig.focusY;
    s.mode = 'air';
    for (let i = 0; i < 30; i += 1) {
        s.y = DEFAULT_TUNING.jumpHeight * Math.sin((Math.PI * i) / 30);
        updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    }
    assert.ok(Math.abs(rig.focusY - y0) < 1e-9);
    s.mode = 'ground';
    s.y = 4;
    for (let i = 0; i < 180; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(rig.focusY - (y0 + 4)) < 0.05);
});

void test('stick : zone morte radiale, puis toute l’amplitude ; réglages relus bornés', () => {
    assert.deepEqual(radial(0.1, 0.1), { x: 0, y: 0 });
    assert.ok(Math.abs(radial(1, 0).x - 1) < 1e-9);
    const t = readTuning({ runSpeed: 999, gravity: 'x', inconnu: 3 });
    assert.equal(t.runSpeed, TUNING_FIELDS.find((f) => f.key === 'runSpeed')?.max);
    assert.equal(t.gravity, DEFAULT_TUNING.gravity);
    for (const f of TUNING_FIELDS) assert.ok(DEFAULT_TUNING[f.key] >= f.min && DEFAULT_TUNING[f.key] <= f.max, f.key);
});

void test('la salle : onze coins, chacun avec un sol sous son entrée', () => {
    const room = buildRoom();
    assert.deepEqual(
        room.corners.map((c) => c.title),
        [
            'Course',
            'Hauteurs',
            'Vides',
            'Plané',
            'Saut au mur',
            'Rebords',
            'Frappe',
            'Sauts enchaînés',
            'Saut en longueur',
            'Saltos',
            'Attaque plongeante',
        ]
    );
    for (const c of room.corners) {
        const s = createState(room);
        Object.assign(s, { x: c.x, y: c.y, z: c.z });
        step(s, room, IDLE, T);
        assert.equal(s.mode, 'ground', c.title);
    }
});

void test('salle mesurée : vide de 5 en courant, puits de 9 par sauts au mur, 9 cases en saut en longueur', () => {
    const gap: Room = {
        ...flatRoom(),
        solids: [
            { x: -20, y: -4, z: -5, w: 20, h: 4, d: 10 },
            { x: 5, y: -4, z: -5, w: 10, h: 4, d: 10 },
            { x: -30, y: -24, z: -20, w: 60, h: 4, d: 40 },
        ],
    };
    const runner = createState(gap);
    runner.x = -12;
    let jumped = false;
    run(runner, gap, T, 3, (st) => {
        const press = !jumped && st.x > -0.4;
        if (press) jumped = true;
        return intent({ moveX: 1, jumpPressed: press, jumpHeld: true });
    });
    assert.equal(runner.y, 0, `vide de 5 franchi (x = ${runner.x})`);

    const shaft = flatRoom([
        { x: 0, y: 0, z: -2, w: 1, h: 9, d: 4 },
        { x: 4, y: 0, z: -2, w: 1, h: 9, d: 4 },
    ]);
    const wall = createState(shaft);
    wall.x = 2.5;
    let toward = 1;
    let best = 0;
    run(wall, shaft, T, 8, (st, i) => {
        best = Math.max(best, st.y);
        if (st.events.includes('wallJump')) toward = -toward;
        const press = i === 0 || (st.mode === 'wall' && st.modeTime > 0.03);
        return intent({ moveX: toward, jumpPressed: press, jumpHeld: true });
    });
    assert.ok(best > 9 - 1.4, `remonté à ${best.toFixed(2)}`);

    const longGap: Room = {
        ...flatRoom(),
        solids: [
            { x: -20, y: -4, z: -5, w: 20, h: 4, d: 10 },
            { x: 9, y: -4, z: -5, w: 10, h: 4, d: 10 },
            { x: -30, y: -24, z: -20, w: 60, h: 4, d: 40 },
        ],
    };
    const jumper = createState(longGap);
    jumper.x = -12;
    let at = -1;
    run(jumper, longGap, T, 3, (st, i) => {
        if (at < 0 && st.x > -0.6) at = i;
        const crouching = at >= 0 && i < at + 3;
        return intent({
            moveX: 1,
            crouchHeld: crouching,
            crouchPressed: i === at,
            jumpPressed: i === at + 2,
            jumpHeld: true,
        });
    });
    assert.equal(jumper.y, 0, `9 cases franchies en saut en longueur (x = ${jumper.x})`);
});
