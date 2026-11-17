// Echo v2, étape 2 (3D) : la palette de mouvements et la caméra. Ces tests protègent les propriétés chiffrées
// des réglages ; le ressenti, lui, se valide manette en main.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRig, moveBasis, updateRig, wrap } from '../../Scripts/echo2/Camera.ts';
import { radial } from '../../Scripts/echo2/Input.ts';
import { buildRoom, type Room, type Solid } from '../../Scripts/echo2/Room.ts';
import { createState, groundBelow, HEIGHT, IDLE, RADIUS, step, STEP, type Intent, type State } from '../../Scripts/echo2/Sim.ts';
import { DEFAULT_TUNING, readTuning, TUNING_FIELDS, type Tuning } from '../../Scripts/echo2/Tuning.ts';

function flatRoom(extra: Solid[] = []): Room {
    return {
        solids: [{ x: -50, y: -4, z: -50, w: 200, h: 4, d: 100 }, ...extra],
        targets: [],
        corners: [{ title: 'essai', hint: '', x: 0, y: 0, z: 0 }],
        marks: [],
        spawn: { x: 0, y: 0, z: 0 },
        killY: -30,
    };
}

const intent = (patch: Partial<Intent> = {}): Intent => ({ ...IDLE, ...patch });

function run(s: State, room: Room, t: Tuning, seconds: number, input: (s: State, i: number) => Intent) {
    const n = Math.round(seconds / STEP);
    for (let i = 0; i < n; i += 1) step(s, room, input(s, i), t);
}

function peakOfJump(t: Tuning, holdSteps: number): number {
    const room = flatRoom();
    const s = createState(room);
    let peak = 0;
    run(s, room, { ...t, glideOnHold: 0 }, 2, (st, i) => {
        peak = Math.max(peak, st.y);
        return intent({ jumpPressed: i === 0, jumpHeld: i < holdSteps });
    });
    return peak;
}

void test('saut d’Odyssey à l’arrêt : 2,26 cases bouton gardé, 0,92 sur un appui, entre les deux selon l’appui', () => {
    const full = peakOfJump(DEFAULT_TUNING, 1000);
    assert.ok(Math.abs(full - 2.26) < 0.06, `sommet ${full}`);
    const tap = peakOfJump(DEFAULT_TUNING, 1);
    assert.ok(Math.abs(tap - 0.92) < 0.1, `petit saut ${tap}`);
    const mid = peakOfJump(DEFAULT_TUNING, 9);
    assert.ok(tap + 0.2 < mid && mid < full - 0.2, `${tap} < ${mid} < ${full}`);
});

void test('saut d’Odyssey en pleine course : plus haut (2,73 cases)', () => {
    const room = flatRoom();
    const s = createState(room);
    run(s, room, DEFAULT_TUNING, 1.5, () => intent({ moveX: 1 }));
    let peak = 0;
    run(s, room, { ...DEFAULT_TUNING, glideOnHold: 0 }, 1.5, (st, i) => {
        peak = Math.max(peak, st.y);
        return intent({ moveX: 1, jumpPressed: i === 0, jumpHeld: true });
    });
    assert.ok(Math.abs(peak - 2.73) < 0.08, `sommet en course ${peak}`);
});

void test('course analogique dans toutes les directions : vitesse, diagonale juste, freinage, regard tourné', () => {
    const room = flatRoom();
    const s = createState(room);
    const d = Math.SQRT1_2;
    run(s, room, DEFAULT_TUNING, 1, () => intent({ moveX: d, moveZ: d }));
    assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - DEFAULT_TUNING.runSpeed) < 1e-9, 'pas plus vite en diagonale');
    assert.ok(Math.abs(s.yaw - Math.PI / 4) < 1e-6, `regard ${s.yaw}`);
    run(s, room, DEFAULT_TUNING, 1, () => intent());
    assert.equal(Math.hypot(s.vx, s.vz), 0);
    const walk = createState(room);
    run(walk, room, DEFAULT_TUNING, 1, () => intent({ moveZ: 0.4 }));
    assert.ok(Math.abs(walk.vz - DEFAULT_TUNING.runSpeed * 0.4) < 1e-9, 'stick à moitié : on marche');
});

void test('un demi-tour brusque en pleine course fait déraper avant de repartir', () => {
    const room = flatRoom();
    const s = createState(room);
    run(s, room, DEFAULT_TUNING, 1, () => intent({ moveX: 1 }));
    let skid = false;
    run(s, room, DEFAULT_TUNING, 1, (st) => {
        if (st.events.includes('skid')) skid = true;
        return intent({ moveX: -1 });
    });
    assert.ok(skid);
    assert.ok(Math.abs(s.vx + DEFAULT_TUNING.runSpeed) < 1e-9);
    assert.ok(Math.abs(wrap(s.yaw + Math.PI / 2)) < 1e-6, `regard ${s.yaw}`);
});

void test('saut juste après le bord (coyote) accepté, trop tard refusé', () => {
    for (const [late, expected] of [
        [0.05, true],
        [0.2, false],
    ] as const) {
        const room: Room = { ...flatRoom(), solids: [{ x: -50, y: -4, z: -50, w: 50, h: 4, d: 100 }, { x: -50, y: -24, z: -50, w: 200, h: 4, d: 100 }] };
        const s = createState(room);
        s.x = -1;
        let leftAt = -1;
        let jumped = false;
        run(s, room, { ...DEFAULT_TUNING, glideOnHold: 0 }, 1, (st, i) => {
            if (st.events.includes('jump')) jumped = true;
            if (leftAt < 0 && st.mode === 'air') leftAt = i;
            const press = leftAt >= 0 && i === leftAt + Math.round(late / STEP);
            return intent({ moveX: 1, jumpPressed: press, jumpHeld: true });
        });
        assert.equal(jumped, expected, `appui ${late} s après le bord`);
    }
});

void test('un appui juste avant l’atterrissage est mémorisé et relance un saut', () => {
    const room = flatRoom();
    const s = createState(room);
    let jumps = 0;
    let sent = false;
    run(s, room, { ...DEFAULT_TUNING, glideOnHold: 0 }, 2, (st, i) => {
        if (st.events.includes('jump')) jumps += 1;
        const press = i === 0 || (!sent && i > 10 && st.vy < 0 && st.y < 0.3 && st.y > 0);
        if (press && i > 0) sent = true;
        return intent({ jumpPressed: press, jumpHeld: press });
    });
    assert.ok(sent);
    assert.equal(jumps, 2);
});

void test('garder saut appuyé fait planer (descente limitée, bien plus loin) ; réglable à 0', () => {
    const room: Room = { ...flatRoom(), solids: [{ x: -10, y: 2, z: -5, w: 10, h: 4, d: 10 }, { x: -50, y: -24, z: -50, w: 300, h: 4, d: 100 }] };
    const reach = (onHold: number) => {
        const s = createState(room);
        s.x = -1;
        s.y = 6;
        let where = Number.NaN;
        let slowest = 0;
        run(s, room, { ...DEFAULT_TUNING, glideOnHold: onHold }, 6, (st, i) => {
            if (st.mode === 'glide' && st.modeTime > 0.4) slowest = Math.min(slowest, st.vy);
            if (Number.isNaN(where) && st.y < 0) where = st.x;
            return intent({ moveX: 1, jumpPressed: i === 0, jumpHeld: true });
        });
        return { where, slowest };
    };
    const glide = reach(1);
    const plain = reach(0);
    assert.ok(glide.where > plain.where + 8, `plané ${glide.where} contre ${plain.where}`);
    assert.ok(glide.slowest >= -DEFAULT_TUNING.glideFall - 0.01, `descente ${glide.slowest}`);
});

void test('contre un mur : glissade lente, puis le saut au mur repousse selon la normale du mur', () => {
    const room = flatRoom([{ x: 2, y: 0, z: -5, w: 1, h: 20, d: 10 }]);
    const s = createState(room);
    s.x = 2 - RADIUS - 0.01;
    s.y = 8;
    s.mode = 'air';
    let slide = 0;
    run(s, room, DEFAULT_TUNING, 1, (st) => {
        if (st.mode === 'wall' && st.modeTime > 0.3) slide = st.vy;
        return intent({ moveX: 1 });
    });
    assert.equal(s.mode, 'wall');
    assert.ok(Math.abs(slide + DEFAULT_TUNING.wallSlide) < 0.01, `glissade ${slide}`);
    step(s, room, intent({ moveX: 1, jumpPressed: true, jumpHeld: true }), DEFAULT_TUNING);
    assert.ok(s.events.includes('wallJump'));
    assert.ok(s.vx < 0 && s.vy > 0 && Math.abs(s.vz) < 1e-9);
    assert.ok(Math.abs(wrap(s.yaw + Math.PI / 2)) < 1e-6, 'regarde à l’opposé du mur');
});

void test('rebord : accroche en descendant (saut tenu compris), on se hisse en poussant vers lui ou on lâche en s’éloignant', () => {
    const ledge = { x: 2, y: 0, z: -2, w: 3, h: 3.4, d: 4 };
    const room = flatRoom([ledge]);
    const s = createState(room);
    s.x = 0.5;
    let hungFor = 0;
    let climbedAt = Number.NaN;
    run(s, room, DEFAULT_TUNING, 1.5, (st, i) => {
        if (st.mode === 'hang') hungFor += STEP;
        if (st.events.includes('climb') && Number.isNaN(climbedAt)) climbedAt = st.y;
        return intent({ moveX: 1, jumpPressed: i === 0, jumpHeld: true });
    });
    assert.equal(climbedAt, 3.4, 'debout sur la corniche');
    assert.ok(hungFor > 0.1 && hungFor < 0.2, `suspendu ${hungFor} s`);

    const t = createState(room);
    t.x = 0.5;
    let grabbed = false;
    run(t, room, DEFAULT_TUNING, 1.2, (st, i) => {
        if (st.mode === 'hang') grabbed = true;
        return intent({ moveX: grabbed ? 0 : 1, jumpPressed: i === 0, jumpHeld: !grabbed });
    });
    assert.equal(t.mode, 'hang');
    assert.ok(Math.abs(t.y + HEIGHT - 3.4) < 1e-9);
    step(t, room, intent({ moveX: -1 }), DEFAULT_TUNING);
    assert.equal(t.mode, 'air');
    run(t, room, DEFAULT_TUNING, 1, () => intent());
    assert.equal(t.y, 0);
});

void test('pas d’accroche à une marche basse : on atterrit à côté', () => {
    const room = flatRoom([{ x: 1, y: 0, z: -2, w: 2, h: 1, d: 4 }]);
    const s = createState(room);
    s.y = 3;
    s.mode = 'air';
    let hung = false;
    run(s, room, DEFAULT_TUNING, 1, (st) => {
        if (st.mode === 'hang') hung = true;
        return intent({ moveX: 0.5 });
    });
    assert.equal(hung, false);
});

void test('après un saut, Brin se pose exactement sur le sol, sans flotter', () => {
    const room = flatRoom([{ x: 3, y: 0, z: -2, w: 3, h: 1, d: 4 }]);
    for (let hold = 1; hold < 60; hold += 7) {
        const s = createState(room);
        run(s, room, DEFAULT_TUNING, 2.5, (_, i) => intent({ moveX: i < 40 ? 1 : 0, jumpPressed: i === 0, jumpHeld: i < hold }));
        assert.equal(s.mode, 'ground');
        assert.ok(s.y === 0 || s.y === 1, `appui ${hold} pas : y = ${s.y}`);
    }
});

void test('la frappe touche un mannequin devant Brin, pas derrière', () => {
    const room = { ...flatRoom(), targets: [{ x: 1.2, y: 0, z: 0, radius: 0.45, height: 1.4 }] };
    const front = createState(room); // regarde vers +x
    step(front, room, intent({ attackPressed: true }), DEFAULT_TUNING);
    run(front, room, DEFAULT_TUNING, 0.2, () => intent());
    assert.equal(front.hits, 1);
    const back = createState(room);
    back.yaw = -Math.PI / 2;
    step(back, room, intent({ attackPressed: true }), DEFAULT_TUNING);
    run(back, room, DEFAULT_TUNING, 0.2, () => intent());
    assert.equal(back.hits, 0);
});

void test('ombre portée : la hauteur du sol sous Brin, le plus haut sous ses pieds', () => {
    const room = flatRoom([{ x: 0, y: 0, z: 0, w: 2, h: 3, d: 2 }]);
    assert.equal(groundBelow(room, 1, 1, 10), 3);
    assert.equal(groundBelow(room, 1, 1, 2), 0);
    assert.equal(groundBelow(room, 5, 5, 10), 0);
});

void test('caméra : le stick avant va là où regarde la caméra, et elle revient derrière Brin quand il court de côté', () => {
    const room = flatRoom();
    const s = createState(room); // regarde vers +x
    const rig = createRig(s, DEFAULT_TUNING);
    const b = moveBasis(rig);
    assert.ok(Math.abs(b.forwardX - 1) < 1e-9 && Math.abs(b.forwardZ) < 1e-9, 'devant = là où regarde Brin au départ');
    assert.ok(Math.abs(b.rightX) < 1e-9 && Math.abs(b.rightZ - 1) < 1e-9, 'droite = +z quand on regarde vers +x');
    // Brin court vers +z (à droite de l'écran) : sans action du joueur, la caméra se remet derrière lui.
    s.vz = DEFAULT_TUNING.runSpeed;
    s.yaw = 0;
    for (let i = 0; i < 300; i += 1) updateRig(rig, s, { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false }, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - Math.PI)) < 0.15, `caméra ${rig.yaw}`);
    // Brin vient vers la caméra : elle ne fait pas volte-face.
    s.vz = -DEFAULT_TUNING.runSpeed;
    s.yaw = Math.PI;
    const before = rig.yaw;
    for (let i = 0; i < 120; i += 1) updateRig(rig, s, { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false }, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - before)) < 0.1);
});

void test('caméra libre quand le joueur la tourne, puis retour derrière Brin (vers où il regarde) après le délai', () => {
    const s = createState(flatRoom()); // regarde vers +x : derrière lui, la caméra est à yaw -π/2
    const rig = createRig(s, DEFAULT_TUNING);
    const idle = { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0, recenter: false };
    // Le joueur tourne la caméra d'un quart de tour à la souris.
    updateRig(rig, s, { ...idle, mouseX: 90 / DEFAULT_TUNING.camMouse }, DEFAULT_TUNING, 1 / 60);
    const turned = rig.yaw;
    assert.ok(Math.abs(wrap(turned + Math.PI)) < 0.01, `caméra tournée ${turned}`);
    // Pendant le délai, elle ne bouge pas, même si Brin court.
    s.vx = DEFAULT_TUNING.runSpeed;
    const delaySteps = Math.floor((DEFAULT_TUNING.camReturnDelay * 60) * 0.9);
    for (let i = 0; i < delaySteps; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - turned)) < 1e-9, 'libre pendant le délai');
    // Ensuite elle revient derrière Brin.
    for (let i = 0; i < 240; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(wrap(rig.yaw - (s.yaw + Math.PI))) < 0.02, `revenue derrière ${rig.yaw}`);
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
    assert.ok(Math.abs(rig.focusY - y0) < 1e-9, 'immobile pendant le saut');
    s.mode = 'ground';
    s.y = 4;
    for (let i = 0; i < 180; i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
    assert.ok(Math.abs(rig.focusY - (y0 + 4)) < 0.05, 'suit le nouveau sol');
});

void test('stick : zone morte radiale, puis toute l’amplitude', () => {
    assert.deepEqual(radial(0.1, 0.1), { x: 0, y: 0 });
    const full = radial(1, 0);
    assert.ok(Math.abs(full.x - 1) < 1e-9);
    const half = radial(0.6, 0);
    assert.ok(half.x > 0.4 && half.x < 0.6);
});

void test('réglages relus bornés ; valeurs par défaut dans leurs bornes', () => {
    const t = readTuning({ runSpeed: 999, gravity: 'x', inconnu: 3 });
    assert.equal(t.runSpeed, TUNING_FIELDS.find((f) => f.key === 'runSpeed')?.max);
    assert.equal(t.gravity, DEFAULT_TUNING.gravity);
    for (const f of TUNING_FIELDS) assert.ok(DEFAULT_TUNING[f.key] >= f.min && DEFAULT_TUNING[f.key] <= f.max, f.key);
});

void test('salle mesurée pour ces sauts : vide de 5 en courant, bloc de 2,25, puits de 9 par sauts au mur', () => {
    // Vide de 5 cases, élan de 6 cases.
    const gap: Room = { ...flatRoom(), solids: [{ x: -10, y: -4, z: -5, w: 10, h: 4, d: 10 }, { x: 5, y: -4, z: -5, w: 10, h: 4, d: 10 }, { x: -20, y: -24, z: -20, w: 60, h: 4, d: 40 }] };
    const runner = createState(gap);
    runner.x = -6;
    let jumped = false;
    run(runner, gap, { ...DEFAULT_TUNING, glideOnHold: 0 }, 2, (st) => {
        const press = !jumped && st.x > -0.4;
        if (press) jumped = true;
        return intent({ moveX: 1, jumpPressed: press, jumpHeld: true });
    });
    assert.equal(runner.y, 0, `vide de 5 franchi (x = ${runner.x})`);

    // Bloc de 2,25 : saut à l'arrêt, bouton gardé, en avançant.
    const block = flatRoom([{ x: 1, y: 0, z: -2, w: 2.5, h: 2.25, d: 4 }]);
    const climber = createState(block);
    climber.x = 0.3;
    let onTop = false;
    run(climber, block, { ...DEFAULT_TUNING, glideOnHold: 0 }, 1, (st, i) => {
        if (st.mode === 'ground' && st.y === 2.25) onTop = true;
        return intent({ moveX: i > 8 ? 1 : 0, jumpPressed: i === 0, jumpHeld: true });
    });
    assert.ok(onTop, 'posé sur le bloc de 2,25');

    // Puits de 9 cases : sauter au mur en poussant vers le mur touché.
    const shaft = flatRoom([{ x: 0, y: 0, z: -2, w: 1, h: 9, d: 4 }, { x: 4, y: 0, z: -2, w: 1, h: 9, d: 4 }]);
    const wall = createState(shaft);
    wall.x = 2.5;
    let toward = 1;
    let best = 0;
    run(wall, shaft, { ...DEFAULT_TUNING, glideOnHold: 0 }, 8, (st, i) => {
        best = Math.max(best, st.y);
        if (st.events.includes('wallJump')) toward = -toward;
        const press = i === 0 || (st.mode === 'wall' && st.modeTime > 0.03);
        return intent({ moveX: toward, jumpPressed: press, jumpHeld: true });
    });
    assert.ok(best > 9 - HEIGHT, `remonté à ${best.toFixed(2)} (mains au sommet)`);
});

void test('la salle 3D : sept coins, chacun avec un sol sous son entrée', () => {
    const room = buildRoom();
    assert.deepEqual(
        room.corners.map((c) => c.title),
        ['Course', 'Hauteurs', 'Vides', 'Plané', 'Saut au mur', 'Rebords', 'Frappe']
    );
    for (const c of room.corners) {
        const s = createState(room);
        Object.assign(s, { x: c.x, y: c.y, z: c.z });
        step(s, room, IDLE, DEFAULT_TUNING);
        assert.equal(s.mode, 'ground', c.title);
    }
});
