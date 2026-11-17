// Echo v2, étape 2 : la palette de mouvements. Ces tests protègent les propriétés chiffrées des réglages
// (hauteurs, aides au saut, plané, mur, rebord, frappe) ; le ressenti, lui, se valide manette en main.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoom, type Room, type Solid } from '../../Scripts/echo2/Room.ts';
import { createState, HEIGHT, IDLE, step, STEP, WIDTH, type Intent, type State } from '../../Scripts/echo2/Sim.ts';
import { DEFAULT_TUNING, readTuning, TUNING_FIELDS, type Tuning } from '../../Scripts/echo2/Tuning.ts';

function flatRoom(extra: Solid[] = []): Room {
    return {
        solids: [{ x: -50, y: -4, w: 200, h: 4 }, ...extra],
        targets: [],
        corners: [{ x: 0, spawnY: 0, title: 'essai', hint: '' }],
        marks: [],
        spawn: { x: 0, y: 0 },
        killY: -30,
        bounds: { left: -50, right: 150, top: 30 },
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
    run(s, room, t, 2, (st, i) => {
        peak = Math.max(peak, st.y);
        return intent({ jumpPressed: i === 0, jumpHeld: i < holdSteps });
    });
    return peak;
}

void test('le saut tenu atteint la hauteur maximale réglée (à 5 % près, bonus de sommet compris)', () => {
    const peak = peakOfJump(DEFAULT_TUNING, 1000);
    assert.ok(Math.abs(peak - DEFAULT_TUNING.jumpHeight) / DEFAULT_TUNING.jumpHeight < 0.05, `sommet ${peak}`);
    const higher = peakOfJump({ ...DEFAULT_TUNING, jumpHeight: 5 }, 1000);
    assert.ok(Math.abs(higher - 5) / 5 < 0.05, `sommet ${higher}`);
});

void test('un appui bref donne le petit saut, la hauteur varie avec la durée d’appui', () => {
    const tap = peakOfJump(DEFAULT_TUNING, 1);
    assert.ok(Math.abs(tap - DEFAULT_TUNING.minJumpHeight) < 0.15, `petit saut ${tap}`);
    const mid = peakOfJump(DEFAULT_TUNING, 8);
    const full = peakOfJump(DEFAULT_TUNING, 1000);
    assert.ok(tap < mid && mid < full, `${tap} < ${mid} < ${full}`);
});

void test('la course atteint sa vitesse, freine et fait demi-tour', () => {
    const room = flatRoom();
    const s = createState(room);
    run(s, room, DEFAULT_TUNING, 0.5, () => intent({ x: 1 }));
    assert.equal(s.vx, DEFAULT_TUNING.runSpeed);
    run(s, room, DEFAULT_TUNING, 0.5, () => intent());
    assert.equal(s.vx, 0);
    run(s, room, DEFAULT_TUNING, 0.5, () => intent({ x: -1 }));
    assert.equal(s.vx, -DEFAULT_TUNING.runSpeed);
    assert.equal(s.facing, -1);
});

void test('on peut encore sauter juste après avoir quitté le bord (coyote), pas après', () => {
    for (const [late, expectJump] of [
        [0.05, true],
        [0.2, false],
    ] as const) {
        const room: Room = { ...flatRoom(), solids: [{ x: -50, y: -4, w: 50, h: 4 }, { x: -50, y: -20, w: 200, h: 4 }] };
        let leftAt = -1;
        const s2 = createState(room);
        s2.x = -1;
        let sawJump = false;
        leftAt = -1;
        run(s2, room, DEFAULT_TUNING, 1, (st, i) => {
            if (st.events.includes('jump')) sawJump = true;
            if (leftAt < 0 && st.mode === 'air') leftAt = i;
            const press = leftAt >= 0 && i === leftAt + Math.round(late / STEP);
            return intent({ x: 1, jumpPressed: press, jumpHeld: true });
        });
        assert.equal(sawJump, expectJump, `appui ${late} s après le bord`);
    }
});

void test('un appui juste avant l’atterrissage est mémorisé et relance un saut', () => {
    const room = flatRoom();
    const s = createState(room);
    let jumps = 0;
    let pressed = false;
    run(s, room, DEFAULT_TUNING, 2, (st, i) => {
        if (st.events.includes('jump')) jumps += 1;
        // Premier saut, puis appui quand Brin redescend à 0,3 case du sol.
        const press = i === 0 || (!pressed && i > 10 && st.vy < 0 && st.y < 0.3 && st.y > 0);
        if (press && i > 0) pressed = true;
        return intent({ jumpPressed: press, jumpHeld: press });
    });
    assert.ok(pressed, 'appui envoyé en descente');
    assert.equal(jumps, 2);
});

void test('le plané limite la vitesse de descente et va plus loin qu’un saut simple', () => {
    const room: Room = { ...flatRoom(), solids: [{ x: -10, y: 2, w: 10, h: 4 }, { x: -50, y: -20, w: 300, h: 4 }] };
    const distance = (glide: boolean) => {
        const s = createState(room);
        s.x = -1;
        s.y = 6;
        let fall = 0;
        let reach = Number.NaN;
        run(s, room, DEFAULT_TUNING, 6, (st, i) => {
            if (st.mode === 'glide' && st.modeTime > 0.4) fall = Math.min(fall, st.vy);
            if (Number.isNaN(reach) && st.y < 0) reach = st.x;
            const press = i === 0 || (glide && i === 40);
            return intent({ x: 1, jumpPressed: press, jumpHeld: i < 30 || (glide && i >= 40) });
        });
        return { x: reach, fall };
    };
    const plain = distance(false);
    const glide = distance(true);
    assert.ok(glide.x > plain.x + 8, `plané ${glide.x} contre ${plain.x}`);
    assert.ok(glide.fall >= -DEFAULT_TUNING.glideFall - 0.01, `descente ${glide.fall}`);
});

void test('contre un mur on glisse lentement, et le saut au mur repousse du côté opposé', () => {
    const room = flatRoom([{ x: 2, y: 0, w: 1, h: 20 }]);
    const s = createState(room);
    s.x = 2 - WIDTH / 2 - 0.01;
    s.y = 8;
    s.mode = 'air';
    let slide = 0;
    run(s, room, DEFAULT_TUNING, 1, (st) => {
        if (st.mode === 'wall' && st.modeTime > 0.3) slide = st.vy;
        return intent({ x: 1 });
    });
    assert.equal(s.mode, 'wall');
    assert.ok(Math.abs(slide + DEFAULT_TUNING.wallSlide) < 0.01, `glissade ${slide}`);
    step(s, room, intent({ x: 1, jumpPressed: true, jumpHeld: true }), DEFAULT_TUNING);
    assert.ok(s.events.includes('wallJump'));
    assert.ok(s.vx < 0 && s.vy > 0);
    assert.equal(s.facing, -1);
});

void test('en tombant contre un rebord à portée, Brin s’accroche, monte avec haut, lâche avec bas', () => {
    const ledge = { x: 2, y: 0, w: 3, h: 4.4 };
    const room = flatRoom([ledge]);
    const s = createState(room);
    s.x = 0.5;
    let grabbed = false;
    run(s, room, DEFAULT_TUNING, 1.2, (st, i) => {
        if (st.mode === 'hang') grabbed = true;
        return intent({ x: grabbed ? 0 : 1, jumpPressed: i === 0, jumpHeld: !grabbed });
    });
    assert.ok(grabbed, 'accroché');
    assert.equal(s.mode, 'hang');
    assert.ok(Math.abs(s.y + HEIGHT - 4.4) < 1e-9);
    step(s, room, intent({ y: 1 }), DEFAULT_TUNING);
    assert.equal(s.mode, 'ground');
    assert.equal(s.y, 4.4);

    const t = createState(room);
    t.x = 0.5;
    grabbed = false;
    run(t, room, DEFAULT_TUNING, 1.2, (st, i) => {
        if (st.mode === 'hang') grabbed = true;
        return intent({ x: grabbed ? 0 : 1, jumpPressed: i === 0, jumpHeld: !grabbed });
    });
    step(t, room, intent({ y: -1 }), DEFAULT_TUNING);
    assert.equal(t.mode, 'air');
    run(t, room, DEFAULT_TUNING, 1, () => intent());
    assert.equal(t.mode, 'ground');
    assert.equal(t.y, 0);
});

void test('comme dans les grands jeux 3D : pousser vers le rebord hisse Brin (après un court temps suspendu), saut tenu compris', () => {
    const room = flatRoom([{ x: 2, y: 0, w: 3, h: 4.4 }]);
    const s = createState(room);
    s.x = 0.5;
    let hungFor = 0;
    let climbedAt = Number.NaN;
    run(s, room, DEFAULT_TUNING, 1.5, (st, i) => {
        if (st.mode === 'hang') hungFor += STEP;
        if (st.events.includes('climb') && Number.isNaN(climbedAt)) climbedAt = st.y;
        return intent({ x: 1, jumpPressed: i === 0, jumpHeld: true }); // saut gardé appuyé : il plane, puis s'accroche
    });
    assert.equal(climbedAt, 4.4, 'debout sur la corniche');
    assert.ok(hungFor > 0.1 && hungFor < 0.2, `suspendu ${hungFor} s`);
});

void test('garder saut appuyé ouvre le plané dès la descente ; réglable à 0 pour l’empêcher', () => {
    const room = flatRoom();
    for (const [onHold, expected] of [
        [1, true],
        [0, false],
    ] as const) {
        const s = createState(room);
        let glided = false;
        run(s, room, { ...DEFAULT_TUNING, glideOnHold: onHold }, 1.5, (st, i) => {
            if (st.mode === 'glide') glided = true;
            return intent({ jumpPressed: i === 0, jumpHeld: true });
        });
        assert.equal(glided, expected, `glideOnHold ${onHold}`);
    }
});

void test('pas d’accroche à une marche basse : on atterrit à côté', () => {
    const room = flatRoom([{ x: 1, y: 0, w: 2, h: 1 }]);
    const s = createState(room);
    s.x = 0;
    s.y = 3;
    s.mode = 'air';
    let hung = false;
    run(s, room, DEFAULT_TUNING, 1, (st) => {
        if (st.mode === 'hang') hung = true;
        return intent({ x: 0.5 });
    });
    assert.equal(hung, false);
});

void test('la frappe touche un mannequin devant soi, pas derrière', () => {
    const room = { ...flatRoom(), targets: [{ x: 1, y: 0, w: 0.8, h: 1.4 }] };
    const s = createState(room);
    step(s, room, intent({ attackPressed: true }), DEFAULT_TUNING);
    run(s, room, DEFAULT_TUNING, 0.2, () => intent());
    assert.equal(s.hits, 1);
    const back = createState(room);
    back.facing = -1;
    step(back, room, intent({ attackPressed: true }), DEFAULT_TUNING);
    run(back, room, DEFAULT_TUNING, 0.2, () => intent());
    assert.equal(back.hits, 0);
});

void test('les réglages relus restent dans leurs bornes et ignorent l’inconnu', () => {
    const t = readTuning({ runSpeed: 999, gravity: 'x', inconnu: 3 });
    const field = TUNING_FIELDS.find((f) => f.key === 'runSpeed');
    assert.equal(t.runSpeed, field?.max);
    assert.equal(t.gravity, DEFAULT_TUNING.gravity);
    for (const f of TUNING_FIELDS) {
        assert.ok(DEFAULT_TUNING[f.key] >= f.min && DEFAULT_TUNING[f.key] <= f.max, f.key);
    }
});

void test('la salle d’essai : sept coins, chacun avec un sol sous son point d’entrée', () => {
    const room = buildRoom();
    assert.deepEqual(
        room.corners.map((c) => c.title),
        ['Course', 'Hauteurs', 'Vides', 'Plané', 'Saut au mur', 'Rebords', 'Frappe']
    );
    // Rien ne chevauche le point de départ, chaque coin a un sol sous son point d'entrée.
    for (const corner of room.corners) {
        const s = createState(room);
        s.x = corner.x + 1;
        s.y = corner.spawnY;
        step(s, room, IDLE, DEFAULT_TUNING);
        assert.equal(s.mode, 'ground', corner.title);
    }
});
