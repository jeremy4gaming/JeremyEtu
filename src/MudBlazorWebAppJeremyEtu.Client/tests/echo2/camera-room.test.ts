// Echo v2, étape 2 (3D) : caméra, zone morte du stick et salle d'essai.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRig, createSteering, moveBasis, updateRig, wrap } from '../../Scripts/echo2/Camera.ts';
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

void test('tourner la caméra ne change pas la direction de Brin tant que le stick reste tenu (comme Odyssey)', () => {
    const s = createState(flatRoom());
    const rig = createRig(s, DEFAULT_TUNING);
    const steering = createSteering();
    const idle = { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false };
    const first = steering.world(rig, 0, 1); // stick vers l'avant
    updateRig(rig, s, { ...idle, mouseX: 1.2 / (DEFAULT_TUNING.camMouse * (Math.PI / 180)) }, DEFAULT_TUNING, 1 / 60);
    const held = steering.world(rig, 0, 1);
    assert.ok(Math.abs(held.x - first.x) < 1e-6 && Math.abs(held.z - first.z) < 1e-6, 'même cap dans le monde');
    // Le suivi automatique, lui, oriente Brin : stick tenu à gauche, il tourne en rond au lieu de filer tout droit.
    const auto = createSteering();
    const circling = createRig(s, DEFAULT_TUNING);
    const start = auto.world(circling, -1, 0);
    circling.yaw += 0.8; // retour automatique de la caméra derrière Brin
    const later = auto.world(circling, -1, 0);
    assert.ok(Math.abs(wrap(Math.atan2(later.x, later.z) - Math.atan2(start.x, start.z))) > 0.7, 'il tourne');
    // Petit ajustement du stick : toujours le même repère.
    const nudged = steering.world(rig, 0.2, 1);
    assert.ok(Math.abs(Math.atan2(nudged.x, nudged.z) - Math.atan2(first.x, first.z)) < 0.25);
    // Stick relâché puis repris : le nouveau point de vue de la caméra compte.
    steering.world(rig, 0, 0);
    const again = steering.world(rig, 0, 1);
    const b = moveBasis(rig);
    assert.ok(Math.abs(again.x - b.forwardX) < 1e-9 && Math.abs(again.z - b.forwardZ) < 1e-9, 'repère de la caméra');
});

void test('caméra à la souris : elle reste où le joueur l’a mise ; recentrage ou stick : suivi automatique', () => {
    const s = createState(flatRoom());
    const rig = createRig(s, DEFAULT_TUNING);
    const idle = { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false };
    updateRig(rig, s, { ...idle, mouseX: 90 / DEFAULT_TUNING.camMouse }, DEFAULT_TUNING, 1 / 60);
    const placed = rig.yaw;
    s.vx = DEFAULT_TUNING.runSpeed;
    for (let i = 0; i < 300; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - placed)) < 1e-9, 'reste libre, même longtemps après');
    updateRig(rig, s, { ...idle, recenter: true }, DEFAULT_TUNING, 1 / 60);
    for (let i = 0; i < 60; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - (s.yaw + Math.PI))) < 0.02, 'recentrée derrière Brin');
});

void test('caméra au stick : libre pendant le délai, puis retour derrière Brin', () => {
    const s = createState(flatRoom());
    const rig = createRig(s, DEFAULT_TUNING);
    const idle = { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false };
    for (let i = 0; i < 30; i += 1) updateRig(rig, s, { ...idle, stickX: 1 }, DEFAULT_TUNING, 1 / 60);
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

void test('la salle : neuf coins, chacun avec un sol sous son entrée', () => {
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
            'Attaque plongeante',
            'Monde ouvert',
        ]
    );
    for (const c of room.corners) {
        const s = createState(room);
        Object.assign(s, { x: c.x, y: c.y, z: c.z });
        step(s, room, IDLE, T);
        assert.equal(s.mode, 'ground', c.title);
    }
});

void test('salle mesurée : vide de 5 en courant, puits de 9 par sauts au mur', () => {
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
});
