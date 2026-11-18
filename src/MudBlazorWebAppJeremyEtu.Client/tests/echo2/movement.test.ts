// Echo v2, étape 2 (3D) : les verbes de Brin, d'après Super Mario Odyssey, et la caméra. Ces tests protègent les
// propriétés chiffrées ; le ressenti, lui, se valide manette en main.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRig, moveBasis, updateRig, wrap } from '../../Scripts/echo2/Camera.ts';
import { radial } from '../../Scripts/echo2/Input.ts';
import { buildRoom, type Room, type Solid } from '../../Scripts/echo2/Room.ts';
import { createState, groundBelow, IDLE, RADIUS, step, STEP, type Intent, type State } from '../../Scripts/echo2/Sim.ts';
import { DEFAULT_TUNING, readTuning, TUNING_FIELDS, type Tuning } from '../../Scripts/echo2/Tuning.ts';

const T: Tuning = { ...DEFAULT_TUNING, glideOnHold: 0 };

function flatRoom(extra: Solid[] = [], targets: Room['targets'] = []): Room {
    return {
        solids: [{ x: -100, y: -4, z: -100, w: 300, h: 4, d: 200 }, ...extra],
        targets,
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

/** Court vers +x à pleine vitesse pendant `seconds`. */
function runUp(s: State, room: Room, seconds = 1.5) {
    run(s, room, T, seconds, () => intent({ moveX: 1 }));
}

function peak(s: State, room: Room, t: Tuning, seconds: number, input: (s: State, i: number) => Intent): number {
    let top = s.y;
    run(s, room, t, seconds, (st, i) => {
        top = Math.max(top, st.y);
        return input(st, i);
    });
    return top;
}

void test('saut simple d’Odyssey : 0,92 case sur un appui, 2,26 bouton gardé, 2,73 en pleine course', () => {
    const room = flatRoom();
    const tap = peak(createState(room), room, T, 1.5, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: i < 1 }));
    const full = peak(createState(room), room, T, 1.5, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: true }));
    assert.ok(Math.abs(tap - 0.92) < 0.1, `appui ${tap}`);
    assert.ok(Math.abs(full - 2.26) < 0.06, `gardé ${full}`);
    const runner = createState(room);
    runUp(runner, room);
    const fast = peak(runner, room, T, 1.5, (_, i) => intent({ moveX: 1, jumpPressed: i === 0, jumpHeld: true }));
    assert.ok(Math.abs(fast - 2.73) < 0.08, `en course ${fast}`);
});

void test('course d’Odyssey : vitesse selon l’inclinaison du stick, 0,67 s pour la pleine vitesse, arrêt en 0,17 s', () => {
    const room = flatRoom();
    const s = createState(room);
    run(s, room, T, 0.5, () => intent({ moveX: 1 }));
    assert.ok(Math.hypot(s.vx, s.vz) < T.runSpeed, 'encore en accélération à 0,5 s');
    run(s, room, T, 0.3, () => intent({ moveX: 1 }));
    assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - T.runSpeed) < 1e-9, 'pleine vitesse à 0,8 s');
    run(s, room, T, 0.2, () => intent());
    assert.equal(Math.hypot(s.vx, s.vz), 0);
    const walk = createState(room);
    run(walk, room, T, 1.5, () => intent({ moveX: 0.5 }));
    assert.ok(Math.abs(Math.hypot(walk.vx, walk.vz) - (T.runSpeed * (3 + 11 * 0.5)) / 14) < 1e-9, 'stick à moitié');
});

void test('virage progressif : la rotation accélère sans dépasser son plafond, et finit pile dans l’axe du stick', () => {
    const room = flatRoom();
    const s = createState(room); // regarde vers +x
    runUp(s, room);
    let fastest = 0;
    let steps = 0;
    run(s, room, T, 1, (st) => {
        fastest = Math.max(fastest, Math.abs(st.spin));
        if (Math.abs(wrap(st.yaw)) > 1e-6) steps += 1;
        return intent({ moveZ: 1 }); // quart de tour vers +z
    });
    assert.ok(fastest <= (T.turnRate * Math.PI) / 180 + 1e-9, `rotation ${fastest}`);
    assert.ok(Math.abs(wrap(s.yaw)) < 1e-9, 'aligné sur le stick');
    assert.ok(steps * STEP > 0.2, `le quart de tour prend du temps (${(steps * STEP).toFixed(2)} s)`);
});

void test('demi-tour en deux temps : freinage, pivot, puis relance au-delà de la vitesse de course', () => {
    const room = flatRoom();
    const s = createState(room);
    runUp(s, room);
    const seen: string[] = [];
    let best = 0;
    run(s, room, T, 1, (st) => {
        for (const e of st.events) if (e === 'skid' || e === 'pivot') seen.push(e);
        if (st.vx < 0) best = Math.max(best, -st.vx);
        return intent({ moveX: -1 });
    });
    assert.deepEqual(seen, ['skid', 'pivot']);
    assert.ok(best > T.runSpeed + 0.5, `relance ${best}`);
    assert.ok(Math.abs(wrap(s.yaw + Math.PI / 2)) < 1e-9);
});

void test('saut juste après le bord accepté, trop tard refusé ; saut mémorisé juste avant la réception', () => {
    for (const [late, expected] of [
        [0.05, true],
        [0.2, false],
    ] as const) {
        const room: Room = { ...flatRoom(), solids: [{ x: -50, y: -4, z: -50, w: 50, h: 4, d: 100 }, { x: -50, y: -24, z: -50, w: 200, h: 4, d: 100 }] };
        const s = createState(room);
        s.x = -3;
        run(s, room, T, 0.5, () => intent({ moveX: 1 }));
        let leftAt = -1;
        let jumped = false;
        run(s, room, T, 1, (st, i) => {
            if (st.events.includes('jump')) jumped = true;
            if (leftAt < 0 && st.mode === 'air') leftAt = i;
            const press = leftAt >= 0 && i === leftAt + Math.round(late / STEP);
            return intent({ moveX: 1, jumpPressed: press, jumpHeld: true });
        });
        assert.equal(jumped, expected, `appui ${late} s après le bord`);
    }
    const room = flatRoom();
    const s = createState(room);
    let jumps = 0;
    let sent = false;
    run(s, room, T, 2, (st, i) => {
        if (st.events.includes('jump')) jumps += 1;
        const press = i === 0 || (!sent && i > 10 && st.vy < 0 && st.y < 0.25 && st.y > 0);
        if (press && i > 0) sent = true;
        return intent({ jumpPressed: press, jumpHeld: press });
    });
    assert.ok(sent);
    assert.equal(jumps, 2);
});

/** Court, puis enchaîne `count` sauts en resautant dès la réception ; renvoie les sommets et les sortes de saut. */
function chain(count: number, delay = 0): { peaks: number[]; kinds: string[] } {
    const room = flatRoom();
    const s = createState(room);
    runUp(s, room, 1);
    const peaks: number[] = [];
    const kinds: string[] = [];
    let wait = -1;
    let top = 0;
    run(s, room, T, 6, (st, i) => {
        if (st.events.includes('jump')) kinds.push(st.jump);
        if (st.mode === 'air') top = Math.max(top, st.y);
        if (st.events.includes('land')) {
            peaks.push(top);
            top = 0;
            wait = Math.round(delay / STEP);
        }
        const press = kinds.length < count && (i === 0 || wait === 0);
        if (wait >= 0) wait -= 1;
        return intent({ moveX: 1, jumpPressed: press, jumpHeld: true });
    });
    return { peaks, kinds };
}

void test('sauts enchaînés : trois sauts de plus en plus hauts en resautant dès la réception (3ᵉ ≈ 4,9 cases)', () => {
    const { peaks, kinds } = chain(3);
    assert.deepEqual(kinds, ['single', 'double', 'triple']);
    assert.ok(peaks[0]! < peaks[1]! && peaks[1]! < peaks[2]!, peaks.join(' < '));
    assert.ok(Math.abs(peaks[1]! - T.jump2Height) < 0.08, `2ᵉ ${peaks[1]}`);
    assert.ok(Math.abs(peaks[2]! - T.jump3Height) < 0.1, `3ᵉ ${peaks[2]}`);
    const late = chain(2, 0.3);
    assert.deepEqual(late.kinds, ['single', 'single'], 'trop tard : on repart du premier saut');
});

void test('saut en longueur : accroupi en courant puis saut, bas et deux fois plus long qu’un saut normal', () => {
    const distance = (crouch: boolean) => {
        const room = flatRoom();
        const s = createState(room);
        runUp(s, room);
        const x0 = s.x;
        let landedAt = Number.NaN;
        let top = 0;
        run(s, room, T, 2, (st, i) => {
            if (st.mode !== 'ground' && st.mode !== 'crouch') top = Math.max(top, st.y);
            if (Number.isNaN(landedAt) && st.events.includes('land')) landedAt = st.x;
            return intent({ moveX: 1, crouchHeld: crouch && i < 3, crouchPressed: crouch && i === 0, jumpPressed: i === 2, jumpHeld: true });
        });
        return { far: landedAt - x0, top };
    };
    const normal = distance(false);
    const long = distance(true);
    assert.ok(long.far > 9 && long.far > normal.far * 1.7, `longueur ${long.far} contre ${normal.far}`);
    assert.ok(long.top < 1.5, `bas : ${long.top}`);
});

void test('salto arrière (accroupi presque à l’arrêt) et salto latéral (pendant un demi-tour) : ≈ 4,5 cases', () => {
    const room = flatRoom();
    const back = createState(room);
    const x0 = back.x;
    const high = peak(back, room, T, 1.5, (_, i) => intent({ crouchHeld: i < 3, crouchPressed: i === 0, jumpPressed: i === 2, jumpHeld: true }));
    assert.ok(Math.abs(high - 4.48) < 0.1, `salto arrière ${high}`);
    assert.ok(back.x < x0 - 1, 'recule');

    const side = createState(room);
    runUp(side, room);
    let kind = '';
    const top = peak(side, room, T, 1.5, (st, i) => {
        if (st.events.includes('jump')) kind = st.jump;
        return intent({ moveX: -1, jumpPressed: i === 3, jumpHeld: true });
    });
    assert.equal(kind, 'side');
    assert.ok(Math.abs(top - 4.48) < 0.1, `salto latéral ${top}`);
    assert.ok(Math.abs(wrap(side.yaw + Math.PI / 2)) < 0.01, 'regarde dans le nouveau sens');
});

void test('attaque plongeante : suspension, chute rapide, immobile à l’impact, saut rebondi très haut ; plaques enfoncées', () => {
    const room = flatRoom([], [{ x: 0, y: 0, z: 0, radius: 0.6, height: 0.15, plate: true }]);
    const s = createState(room);
    let fastest = 0;
    let poundAt = -1;
    run(s, room, T, 1.2, (st, i) => {
        fastest = Math.min(fastest, st.vy);
        if (st.events.includes('poundLand') && poundAt < 0) poundAt = i;
        return intent({ jumpPressed: i === 0, jumpHeld: i < 20, crouchPressed: i === 40, crouchHeld: i >= 40 && i < 45 });
    });
    assert.ok(Math.abs(fastest + T.poundSpeed) < 1e-9, `chute ${fastest}`);
    assert.ok(poundAt > 0);
    assert.equal(s.hits, 1, 'plaque enfoncée');

    const bounce = createState(room);
    let landed = -1;
    const top = peak(bounce, room, T, 2.5, (st, i) => {
        if (landed < 0 && st.events.includes('poundLand')) landed = i;
        const press = landed > 0 && i === landed + 12;
        return intent({ jumpPressed: i === 0 || press, jumpHeld: i < 20 || press, crouchPressed: i === 40 });
    });
    assert.ok(Math.abs(top - (T.poundJumpPower ** 2) / (2 * T.gravity)) < 0.1, `saut rebondi ${top}`);
    // Une frappe ordinaire n'enfonce pas une plaque.
    const plain = createState(flatRoom([], [{ x: 1.2, y: 0, z: 0, radius: 0.6, height: 0.15, plate: true }]));
    step(plain, flatRoom([], [{ x: 1.2, y: 0, z: 0, radius: 0.6, height: 0.15, plate: true }]), intent({ attackPressed: true }), T);
    assert.equal(plain.hits, 0);
});

void test('plongeon : en attaque plongeante puis frappe, Brin file vers l’avant et finit en glissade sur le ventre', () => {
    const room = flatRoom();
    const s = createState(room);
    const modes = new Set<string>();
    run(s, room, T, 2, (st, i) => {
        modes.add(st.mode);
        return intent({ moveX: 1, jumpPressed: i === 0, jumpHeld: i < 20, crouchPressed: i === 40, attackPressed: i === 45 });
    });
    for (const m of ['pound', 'dive', 'slide', 'ground']) assert.ok(modes.has(m), m);
    assert.ok(s.x > 4, `parti loin : ${s.x}`);
});

void test('plané en gardant saut : descente limitée, bien plus loin ; à 0, pas de plané', () => {
    const room: Room = { ...flatRoom(), solids: [{ x: -10, y: 2, z: -5, w: 10, h: 4, d: 10 }, { x: -50, y: -24, z: -50, w: 300, h: 4, d: 100 }] };
    const reach = (onHold: number) => {
        const s = createState(room);
        s.x = -1;
        s.y = 6;
        let where = Number.NaN;
        let slowest = 0;
        run(s, room, { ...T, glideOnHold: onHold }, 6, (st, i) => {
            if (st.mode === 'glide' && st.modeTime > 0.4) slowest = Math.min(slowest, st.vy);
            if (Number.isNaN(where) && st.y < 0) where = st.x;
            return intent({ moveX: 1, jumpPressed: i === 0, jumpHeld: true });
        });
        return { where, slowest };
    };
    const glide = reach(1);
    const plain = reach(0);
    assert.ok(glide.where > plain.where + 8, `plané ${glide.where} contre ${plain.where}`);
    assert.ok(glide.slowest >= -T.glideFall - 0.01, `descente ${glide.slowest}`);
});

void test('mur : glissade à gravité réduite, puis saut au mur d’Odyssey (impulsion, poussée, commandes bloquées)', () => {
    const room = flatRoom([{ x: 2, y: 0, z: -5, w: 1, h: 20, d: 10 }]);
    const s = createState(room);
    s.x = 2 - RADIUS - 0.01;
    s.y = 10;
    s.mode = 'air';
    run(s, room, T, 0.5, () => intent({ moveX: 1 }));
    assert.equal(s.mode, 'wall');
    const free = T.gravity * 0.5;
    assert.ok(-s.vy < free * 0.5, `glisse moins vite qu’en chute libre : ${s.vy}`);
    step(s, room, intent({ moveX: 1, jumpPressed: true, jumpHeld: true }), T);
    assert.ok(s.events.includes('wallJump'));
    assert.equal(s.jump, 'wall');
    assert.ok(Math.abs(s.vx + T.wallJumpPush) < 1e-9 && s.vy > 0);
    assert.ok(Math.abs(s.wallLock - T.wallJumpLock) < 1e-9);
});

void test('rebord : attrapé dans la fenêtre d’Odyssey, longé, monté en poussant vers lui, lâché en s’accroupissant', () => {
    const room = flatRoom([{ x: 2, y: 0, z: -3, w: 3, h: 3.4, d: 6 }]);
    const s = createState(room);
    s.x = 0.5;
    let grabbedAt = Number.NaN;
    run(s, room, T, 1.2, (st, i) => {
        if (Number.isNaN(grabbedAt) && st.mode === 'hang') grabbedAt = st.y;
        return intent({ moveX: st.mode === 'hang' ? 0 : 1, jumpPressed: i === 0, jumpHeld: true });
    });
    assert.equal(s.mode, 'hang');
    // Longer le rebord vers +z (vers la droite quand on fait face à +x).
    const z0 = s.z;
    run(s, room, T, 0.5, () => intent({ moveZ: 1 }));
    assert.ok(Math.abs(s.z - z0 - T.shimmySpeed * 0.5) < 0.05, `longé de ${s.z - z0}`);
    run(s, room, T, 3, () => intent({ moveZ: 1 }));
    assert.ok(s.z <= 3 + 1e-9, 'reste au-dessus du rebord');
    // Monter : pousser vers le rebord, après la montée Brin est debout dessus.
    let climbed = false;
    run(s, room, T, 0.1 + T.climbTime + 0.1, (st) => {
        if (st.events.includes('climb')) climbed = true;
        return intent({ moveX: 1 });
    });
    assert.ok(climbed);
    assert.equal(s.y, 3.4);
    // Lâcher : accroupi.
    const t = createState(room);
    t.x = 0.5;
    run(t, room, T, 1.2, (st, i) => intent({ moveX: st.mode === 'hang' ? 0 : 1, jumpPressed: i === 0, jumpHeld: true }));
    step(t, room, intent({ crouchPressed: true, crouchHeld: true }), T);
    assert.equal(t.mode, 'air');
});

void test('pas d’accroche à une marche basse ni de dos au mur', () => {
    const low = flatRoom([{ x: 1, y: 0, z: -2, w: 2, h: 1, d: 4 }]);
    const s = createState(low);
    s.y = 3;
    s.mode = 'air';
    let hung = false;
    run(s, low, T, 1, (st) => {
        if (st.mode === 'hang') hung = true;
        return intent({ moveX: 0.5 });
    });
    assert.equal(hung, false);
});

void test('la frappe touche un mannequin devant Brin, pas derrière', () => {
    const room = flatRoom([], [{ x: 1.2, y: 0, z: 0, radius: 0.45, height: 1.4 }]);
    const front = createState(room);
    step(front, room, intent({ attackPressed: true }), T);
    run(front, room, T, 0.2, () => intent());
    assert.equal(front.hits, 1);
    const back = createState(room);
    back.yaw = -Math.PI / 2;
    step(back, room, intent({ attackPressed: true }), T);
    run(back, room, T, 0.2, () => intent());
    assert.equal(back.hits, 0);
});

void test('ombre portée : la hauteur du sol sous Brin, le plus haut sous ses pieds', () => {
    const room = flatRoom([{ x: 0, y: 0, z: 0, w: 2, h: 3, d: 2 }]);
    assert.equal(groundBelow(room, 1, 1, 10), 3);
    assert.equal(groundBelow(room, 1, 1, 2), 0);
    assert.equal(groundBelow(room, 5, 5, 10), 0);
});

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
    for (let i = 0; i < Math.floor(DEFAULT_TUNING.camReturnDelay * 60 * 0.9); i += 1) updateRig(rig, s, idle, DEFAULT_TUNING, 1 / 60);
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
        ['Course', 'Hauteurs', 'Vides', 'Plané', 'Saut au mur', 'Rebords', 'Frappe', 'Sauts enchaînés', 'Saut en longueur', 'Saltos', 'Attaque plongeante']
    );
    for (const c of room.corners) {
        const s = createState(room);
        Object.assign(s, { x: c.x, y: c.y, z: c.z });
        step(s, room, IDLE, T);
        assert.equal(s.mode, 'ground', c.title);
    }
});

void test('salle mesurée : vide de 5 en courant, puits de 9 par sauts au mur, 9 cases en saut en longueur', () => {
    const gap: Room = { ...flatRoom(), solids: [{ x: -20, y: -4, z: -5, w: 20, h: 4, d: 10 }, { x: 5, y: -4, z: -5, w: 10, h: 4, d: 10 }, { x: -30, y: -24, z: -20, w: 60, h: 4, d: 40 }] };
    const runner = createState(gap);
    runner.x = -12;
    let jumped = false;
    run(runner, gap, T, 3, (st) => {
        const press = !jumped && st.x > -0.4;
        if (press) jumped = true;
        return intent({ moveX: 1, jumpPressed: press, jumpHeld: true });
    });
    assert.equal(runner.y, 0, `vide de 5 franchi (x = ${runner.x})`);

    const shaft = flatRoom([{ x: 0, y: 0, z: -2, w: 1, h: 9, d: 4 }, { x: 4, y: 0, z: -2, w: 1, h: 9, d: 4 }]);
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

    const longGap: Room = { ...flatRoom(), solids: [{ x: -20, y: -4, z: -5, w: 20, h: 4, d: 10 }, { x: 9, y: -4, z: -5, w: 10, h: 4, d: 10 }, { x: -30, y: -24, z: -20, w: 60, h: 4, d: 40 }] };
    const jumper = createState(longGap);
    jumper.x = -12;
    let at = -1;
    run(jumper, longGap, T, 3, (st, i) => {
        if (at < 0 && st.x > -0.6) at = i;
        const crouching = at >= 0 && i < at + 3;
        return intent({ moveX: 1, crouchHeld: crouching, crouchPressed: i === at, jumpPressed: i === at + 2, jumpHeld: true });
    });
    assert.equal(jumper.y, 0, `9 cases franchies en saut en longueur (x = ${jumper.x})`);
});
