// Echo v2 : mécaniques du monde ouvert qui portent et déplacent Brin (courants d'air, câbles, fleurs-rebonds,
// courants d'eau, plateformes rythmées), jouées avec la vraie simulation et les vrais réglages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ZIP_MAX } from '../../Scripts/echo2/Cables.ts';
import { BLOOM_HEIGHT } from '../../Scripts/echo2/Flows.ts';
import { rhythmic } from '../../Scripts/echo2/Realm.ts';
import { rhythmLook, type RhythmLook } from '../../Scripts/echo2/Rhythm.ts';
import type { Room, Solid } from '../../Scripts/echo2/Room.ts';
import { createState, type State } from '../../Scripts/echo2/Sim.ts';
import { flatRoom, intent, peak, run, T } from './helpers.ts';

const room = (patch: Partial<Room> = {}, extra: Solid[] = []): Room => ({ ...flatRoom(extra), ...patch });
const airborne = (s: State, y: number, x = 0, z = 0) => Object.assign(s, { x, y, z, mode: 'air', vy: 0 });

void test('courant d’air : en plané Brin monte jusqu’en haut de la colonne et y flotte ; sans planer, chute freinée', () => {
    const r = room({ updrafts: [{ x: 0, y: 0, z: 0, radius: 2, height: 14 }] });
    const s = createState(r);
    const hold = { ...T, glideOnHold: 1 };
    run(s, r, hold, 0.4, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: true }));
    const top = peak(s, r, hold, 5, (st) => intent({ jumpHeld: true, moveX: -st.x * 0.3 }));
    assert.equal(s.mode, 'glide');
    assert.ok(top > 11 && top < 14.5, `flotte en haut (${top.toFixed(2)})`);
    const fall = createState(r);
    airborne(fall, 12);
    let fastest = 0;
    run(fall, r, T, 1, (st) => ((fastest = Math.min(fastest, st.vy)), intent()));
    assert.ok(fastest >= -4.4, `chute freinée (${fastest.toFixed(2)})`);
});

void test('tyrolienne : accroché en l’air, Brin glisse vers le bas en accélérant, lâche au bout ou en sautant avec son élan', () => {
    const r = room({ cables: [{ kind: 'zip', a: { x: 0, y: 12, z: 0 }, b: { x: 40, y: 2, z: 0 } }] }, [
        { x: 30, y: -40, z: -10, w: 1, h: 1, d: 1 },
    ]);
    const s = createState(r);
    airborne(s, 12 - 1.45 - 0.3, 1, 0.2);
    const seen = new Set<string>();
    let fastest = 0;
    run(s, r, T, 1.5, (st) => {
        for (const e of st.events) seen.add(e);
        fastest = Math.max(fastest, st.vx);
        return intent();
    });
    assert.ok(seen.has('zip'), 'accroché');
    assert.equal(s.mode, 'hang');
    assert.ok(
        s.x > 6 && fastest > 6 && fastest <= ZIP_MAX + 1e-9,
        `glisse (${s.x.toFixed(1)}, ${fastest.toFixed(1)} c/s)`
    );
    // Sauter : il lâche avec l'élan.
    const speed = s.vx;
    run(s, r, T, 1 / 60, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: true }));
    assert.equal(s.realm.ride, -1);
    assert.ok(s.vy > 7 && Math.abs(s.vx - speed) < 1.5, `élan gardé (${s.vx.toFixed(1)} / ${speed.toFixed(1)})`);
    // Jusqu'au bout sans rien toucher : lâché au bout du câble.
    const end = createState(r);
    airborne(end, 12 - 1.45 - 0.3, 1, 0.2);
    run(end, r, T, 6, () => intent());
    assert.equal(end.realm.ride, -1);
    assert.ok(end.x > 39, 'lâché au bout');
});

void test('liane : saisie en courant, le stick relance le balancement, sauter lâche loin', () => {
    const r = room({ cables: [{ kind: 'vine', a: { x: 4, y: 9, z: 0 }, b: { x: 4, y: 3, z: 0 } }] });
    const s = createState(r);
    Object.assign(s, { x: 3.2, y: 3 - 1.45 - 0.1, mode: 'air', vx: 5, vy: 0 });
    run(s, r, T, 0.05, () => intent({ moveX: 1 }));
    assert.equal(s.realm.ride, 0, 'saisie');
    let maxAngle = 0;
    run(s, r, T, 6, (st) => {
        maxAngle = Math.max(maxAngle, Math.abs(st.realm.rideAt));
        // Relancer dans le sens du mouvement : le balancement grandit.
        return intent({ moveX: st.realm.rideSpeed >= 0 ? 1 : -1 });
    });
    assert.ok(maxAngle > 0.9, `balancement ample (${maxAngle.toFixed(2)} rad)`);
    // Lâcher au point bas en allant vers +x : il part loin.
    run(s, r, T, 4, (st) => intent({ moveX: st.realm.rideSpeed >= 0 ? 1 : -1 }));
    let guard = 0;
    while (!(Math.abs(s.realm.rideAt) < 0.15 && s.realm.rideSpeed > 0) && guard++ < 2000)
        run(s, r, T, 1 / 120, (st) => intent({ moveX: st.realm.rideSpeed >= 0 ? 1 : -1 }));
    const from = s.x;
    run(s, r, T, 1 / 120, () => intent({ jumpPressed: true, jumpHeld: true }));
    assert.equal(s.realm.ride, -1);
    run(s, r, T, 3, () => intent({ moveX: 1, jumpHeld: true }));
    assert.ok(s.x - from > 6, `lâché loin (${(s.x - from).toFixed(1)} cases)`);
});

void test('fleurs-rebonds : rebond à 3,5, puis ×1,3 et ×1,6 en enchaînant d’autres fleurs ; la même fleur ne compte pas', () => {
    const blooms = [0, 6, 12, 18].map((x) => ({ x, y: 0.8, z: 0 }));
    const r = room({ blooms });
    /** Rebondit sur les fleurs dans l'ordre `order` (Brin est déplacé au-dessus de la suivante au sommet). */
    const heights = (order: number[]) => {
        const s = createState(r);
        airborne(s, 3);
        const out: number[] = [];
        let k = 0;
        let top = -Infinity;
        let rising = false;
        run(s, r, T, 8, (st) => {
            if (st.events.includes('bloom')) {
                top = st.y;
                rising = true;
            }
            if (rising && st.vy <= 0) {
                rising = false;
                out.push(top - 0.8);
                k += 1;
                if (k < order.length) st.x = blooms[order[k]!]!.x;
            }
            top = Math.max(top, st.y);
            return intent();
        });
        return out.slice(0, order.length);
    };
    const chained = heights([0, 1, 2, 3]);
    const expect = [1, 1.3, 1.6, 1.6].map((m) => BLOOM_HEIGHT * m);
    chained.forEach((h, i) =>
        assert.ok(Math.abs(h - expect[i]!) < 0.12, `rebond ${i} : ${h.toFixed(2)} / ${expect[i]}`)
    );
    const same = heights([0, 0, 0]);
    same.forEach((h) => assert.ok(Math.abs(h - BLOOM_HEIGHT) < 0.12, `même fleur : ${h.toFixed(2)}`));
});

void test('courant d’eau : entraîne Brin dont les pieds y sont ; un jet le soulève', () => {
    const r = room({
        currents: [
            { x: -5, y: -0.5, z: -5, w: 10, h: 1, d: 10, flowX: 0, flowZ: 3 },
            { x: 20, y: -0.5, z: -1, w: 2, h: 6, d: 2, flowX: 0, flowZ: 0, flowY: 8 },
        ],
    });
    const s = createState(r);
    run(s, r, T, 1, () => intent());
    assert.ok(Math.abs(s.z - 3) < 0.05, `emporté de 3 cases en 1 s (${s.z.toFixed(2)})`);
    const jet = createState(r);
    Object.assign(jet, { x: 21, z: 0 });
    const top = peak(jet, r, T, 2, () => intent());
    assert.ok(top > 5, `soulevé (${top.toFixed(1)})`);
});

void test('plateau tournant : Brin posé dessus tourne avec lui', () => {
    const solids: Solid[] = [];
    const turn = rhythmic(solids, { x: -3, y: -1, z: -3, w: 6, h: 1, d: 6 }, { kind: 'turn', speed: 0.25 });
    const r: Room = { ...flatRoom(), solids, rhythms: [turn], killY: -50 };
    const s = createState(r);
    Object.assign(s, { x: 2, y: 0, z: 0 });
    run(s, r, T, 1, () => intent());
    // Un quart de tour : (2, 0) → (0, -2).
    assert.ok(Math.hypot(s.x - 0, s.z + 2) < 0.05, `${s.x.toFixed(2)} ; ${s.z.toFixed(2)}`);
});

void test('dalle qui bascule et plateforme qui clignote : présentes, tremblent avant, puis Brin tombe', () => {
    const look: RhythmLook = { present: true, warn: 0, angle: 0, flip: 0, grow: 1 };
    const flip = { kind: 'flip' as const, solid: 0, period: 4, home: { x: 0, y: 0, z: 0 } };
    assert.equal(rhythmLook(flip, 1, look).present, true);
    assert.ok(rhythmLook(flip, 2.8, look).warn > 0);
    assert.equal(rhythmLook(flip, 3.5, look).present, false);
    assert.equal(rhythmLook(flip, 4.1, look).present, true);
    const solids: Solid[] = [];
    const blink = rhythmic(solids, { x: -2, y: -1, z: -2, w: 4, h: 1, d: 4 }, { kind: 'blink', period: 3, on: 0.5 });
    const r: Room = { ...flatRoom(), solids, rhythms: [blink], killY: -50 };
    const s = createState(r);
    run(s, r, T, 1.4, () => intent());
    assert.equal(s.y, 0, 'tenu tant qu’elle est là');
    run(s, r, T, 0.5, () => intent());
    assert.ok(s.y < -0.5, 'tombe quand elle part');
});
