// Echo v2 : énigmes, courses, habitants et leurs quêtes, gardien, Gouttes de Source, lanternes et voyage rapide,
// quartiers, sauvegarde — joués avec la vraie simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dialog } from '../../Scripts/echo2/Dwellers.ts';
import { PHASE } from '../../Scripts/echo2/Guardian.ts';
import type { Dweller } from '../../Scripts/echo2/MechanicTypes.ts';
import { restore, snapshot } from '../../Scripts/echo2/Progress.ts';
import { doorway, travelTo } from '../../Scripts/echo2/Realm.ts';
import type { Room, Solid } from '../../Scripts/echo2/Room.ts';
import { createState, type State } from '../../Scripts/echo2/Sim.ts';
import { flatRoom, intent, run, T } from './helpers.ts';

const room = (patch: Partial<Room> = {}, extra: Solid[] = []): Room => ({ ...flatRoom(extra), ...patch });
type Input = (st: State, i: number) => ReturnType<typeof intent>;
const events = (s: State, r: Room, seconds: number, input: Input = () => intent()) => {
    const seen: string[] = [];
    run(s, r, T, seconds, (st, i) => {
        seen.push(...st.events);
        return input(st, i);
    });
    seen.push(...s.events);
    return seen;
};
/** Attaque plongeante depuis 2 cases au-dessus de (x, z). */
const poundAt = (s: State, r: Room, x: number, z: number) => {
    Object.assign(s, { x, z, y: 2, mode: 'air', vy: 0 });
    return events(s, r, 1, (_: State, i: number) => intent({ crouchPressed: i === 0, crouchHeld: i < 10 }));
};

void test('énigme : deux plaques à enfoncer, la porte monte (et porte Brin), la Goutte apparaît', () => {
    const solids: Solid[] = [];
    const door = doorway(solids, { x: 10, y: 0, z: -2, w: 1, h: 3, d: 4 }, 0);
    const r: Room = {
        ...flatRoom(solids),
        switches: [
            { kind: 'plate', x: -4, y: 0, z: 0, group: 0 },
            { kind: 'plate', x: 4, y: 0, z: 0, group: 0 },
        ],
        doors: [door],
        pickups: [{ kind: 'drop', x: 12, y: 0.8, z: 0, objective: 'porte', after: 'group:0' }],
        objectives: [{ id: 'porte', title: 'Derrière la porte' }],
    };
    r.solids.splice(1, 0); // la porte est la boîte n° 1 (après le sol)
    door.solid = 1;
    const s = createState(r);
    assert.ok(poundAt(s, r, -4, 0).includes('switch'));
    assert.ok(!s.realm.flags.includes('group:0'), 'une seule plaque : pas encore');
    const second = poundAt(s, r, 4, 0);
    assert.ok(second.includes('solved') && s.realm.flags.includes('group:0'));
    run(s, r, T, 1.5, () => intent());
    assert.ok(r.solids[1]!.y >= 3 - 1e-9, 'porte ouverte');
    // On passe dessous, on ramasse la Goutte.
    Object.assign(s, { x: 8, z: 0 });
    run(s, r, T, 1, () => intent({ moveX: 1 }));
    assert.equal(s.realm.drops, 1);
});

void test('bouton frappé et plaque à tenir : le groupe n’est résolu que les deux ensemble', () => {
    const r = room({
        switches: [
            { kind: 'button', x: 1.2, y: 0, z: 0, group: 3, time: 4 },
            { kind: 'plate', x: 0, y: 0, z: 0, group: 3, hold: true },
        ],
    });
    const s = createState(r);
    const seen = events(s, r, 0.5, (_: State, i: number) => intent({ attackPressed: i === 0 }));
    assert.ok(seen.includes('switch'));
    assert.ok(s.realm.flags.includes('group:3'), 'Brin se tient sur la plaque et frappe le bouton');
    const alone = createState(r);
    Object.assign(alone, { x: 5 });
    run(alone, r, T, 0.5, (_, i) => intent({ attackPressed: i === 0 }));
    assert.ok(!alone.realm.flags.includes('group:3'));
});

void test('course contre la montre : départ, arrivée à temps, record ; trop lent, raté', () => {
    const r = room({
        races: [{ name: 'Le Sentier', start: { x: 0, y: 0, z: 0 }, finish: { x: 20, y: 0, z: 0, radius: 2 }, time: 4 }],
    });
    const s = createState(r);
    Object.assign(s, { x: -3 });
    const seen = events(s, r, 5, () => intent({ moveX: 1 }));
    assert.ok(
        seen.includes('raceStart') && seen.includes('raceWon'),
        seen.filter((e) => e.startsWith('race')).join(',')
    );
    assert.ok(s.realm.records[0]! > 2 && s.realm.records[0]! < 4, `record ${s.realm.records[0]}`);
    assert.ok(s.realm.flags.includes('race:0'));
    const slow = createState(r);
    Object.assign(slow, { x: -3 });
    const lost = events(slow, r, 6, () => intent({ moveX: 0.25 }));
    assert.ok(lost.includes('raceFail') && !lost.includes('raceWon'));
});

const pepin: Dweller = {
    id: 'pepin',
    name: 'Pépin',
    species: 'moussin',
    x: 1.2,
    y: 0,
    z: 0,
    yaw: 0,
    lines: ['Belle journée.'],
    quest: {
        kind: 'bring',
        item: 'gland',
        count: 2,
        ask: ['Rapporte-moi deux glands.', 'Merci !'],
        thanks: ['Parfaits !'],
    },
};

/** Frappe à côté d'un habitant, puis fait défiler toutes les répliques. */
const talk = (s: State, r: Room) => {
    const seen: string[] = [];
    const press = (patch: Parameters<typeof intent>[0]) => {
        run(s, r, T, 1 / 120, () => intent(patch));
        seen.push(...s.events);
        run(s, r, T, 0.05, (st) => (seen.push(...st.events), intent()));
        seen.push(...s.events);
    };
    press({ attackPressed: true });
    for (let k = 0; k < 10 && s.realm.talk >= 0; k += 1) press({ jumpPressed: true });
    return seen;
};

void test('habitant : frapper à côté ouvre le dialogue (Brin s’arrête), saut pour la suite ; quête « rapporter »', () => {
    const r = room({
        dwellers: [pepin],
        pickups: [
            { kind: 'item', item: 'gland', x: 10, y: 0.6, z: 3 },
            { kind: 'item', item: 'gland', x: 14, y: 0.6, z: 3 },
            { kind: 'drop', x: 1.2, y: 1.5, z: 2, objective: 'pepin', after: 'quest:pepin' },
        ],
    });
    const s = createState(r);
    run(s, r, T, 0.05, (_, i) => intent({ attackPressed: i === 0 }));
    assert.equal(s.realm.talk, 0);
    assert.equal(dialog(s, r)?.text, 'Rapporte-moi deux glands.');
    assert.equal(s.attack, 0, 'pas de coup');
    run(s, r, T, 0.5, () => intent({ moveX: 1 }));
    assert.ok(Math.abs(s.x) < 1e-9, 'immobile pendant le dialogue');
    talk(s, r);
    assert.equal(s.realm.dwellers[0]!.stage, 1);
    Object.assign(s, { z: 3 });
    run(s, r, T, 2.5, () => intent({ moveX: 1 }));
    assert.equal(s.realm.carry['gland'], 2);
    Object.assign(s, { x: 0, z: 0, vx: 0 });
    run(s, r, T, 0.3, () => intent());
    const seen = talk(s, r);
    assert.ok(seen.includes('questDone') && s.realm.flags.includes('quest:pepin'));
    assert.equal(s.realm.carry['gland'], 0);
    run(s, r, T, 0.6, () => intent({ moveZ: 1, jumpPressed: false }));
    Object.assign(s, { x: 1.2, z: 2 });
    run(s, r, T, 0.6, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: true }));
    assert.equal(s.realm.drops, 1, 'la Goutte promise');
});

void test('quêtes « retrouver » et « accompagner »', () => {
    const r = room({
        dwellers: [
            {
                ...pepin,
                id: 'lune',
                quest: { kind: 'find', target: { x: 20, y: 0, z: 0 }, ask: ['Ma flûte !'], thanks: ['Merci.'] },
            },
            {
                ...pepin,
                id: 'vieux',
                x: 1.2,
                z: 30,
                quest: {
                    kind: 'escort',
                    path: [{ x: 1.2, y: 0, z: 40 }],
                    ask: ['Suis-moi.'],
                    thanks: ['Nous y voilà.'],
                },
            },
        ],
    });
    const s = createState(r);
    talk(s, r);
    assert.equal(s.realm.dwellers[0]!.stage, 1);
    Object.assign(s, { x: 19.5 });
    run(s, r, T, 0.1, () => intent());
    assert.equal(s.realm.dwellers[0]!.stage, 2, 'trouvé');
    Object.assign(s, { x: 0 });
    talk(s, r);
    assert.ok(s.realm.flags.includes('quest:lune'));
    // Escorte : il attend si Brin est loin, avance s'il est près.
    Object.assign(s, { x: 0, z: 30 });
    talk(s, r);
    const st = s.realm.dwellers[1]!;
    Object.assign(s, { x: 0, z: 10 });
    const waiting = st.z;
    run(s, r, T, 2, () => intent());
    assert.equal(st.z, waiting, 'attend Brin');
    run(s, r, T, 10, (state) => intent({ moveZ: state.z < st.z - 2 ? 1 : 0 }));
    assert.equal(st.stage, 2, `arrivé (${st.z.toFixed(1)})`);
    Object.assign(s, { x: st.x - 1.2, z: st.z });
    talk(s, r);
    assert.ok(s.realm.flags.includes('quest:vieux'));
});

void test('gardien : se réveille, charge, s’assomme au bord ; trois sauts sur son dos le battent ; ses coups font mal', () => {
    const r = room({ guardians: [{ id: 'roc', name: 'Grondebois', x: 0, y: 0, z: 0, radius: 12 }] });
    const s = createState(r);
    Object.assign(s, { x: 6 });
    const g = s.realm.guardians[0]!;
    let hurt = 0;
    let hits = 0;
    let guard = 0;
    let dropped = false;
    // Brin esquive la charge (pas de côté), puis tombe sur le dos du gardien assommé.
    while (g.phase !== 'down' && guard++ < 120 * 60) {
        run(s, r, T, 1 / 120, () => {
            if (g.phase === 'stunned') {
                if (!dropped) Object.assign(s, { x: g.x, z: g.z, y: 3, mode: 'air', vy: -1 });
                dropped = true;
                return intent();
            }
            dropped = false;
            // Esquive : se tenir loin de l'axe de charge.
            const side = Math.cos(g.yaw) * (s.x - g.x) - Math.sin(g.yaw) * (s.z - g.z);
            return intent({
                moveX: Math.cos(g.yaw) * Math.sign(side || 1),
                moveZ: -Math.sin(g.yaw) * Math.sign(side || 1),
                jumpPressed: g.wave > 0 && Math.abs(Math.hypot(s.x - g.x, s.z - g.z) - g.wave) < 2,
                jumpHeld: true,
            });
        });
        if (s.events.includes('hurt')) hurt += 1;
        if (s.events.includes('bossHit')) hits += 1;
    }
    assert.equal(g.phase, 'down');
    assert.equal(hits, 3);
    assert.ok(s.realm.flags.includes('guardian:roc'));
    assert.ok(hurt >= 0);
    // Rester dans son chemin de charge coûte une feuille.
    const t = createState(r);
    Object.assign(t, { x: 0, z: 6 });
    run(t, r, T, PHASE.wake + PHASE.stalk + PHASE.windup + 1.5, () => intent());
    assert.ok(t.health < 3, 'chargé de plein fouet');
});

void test('lanternes : s’allument au passage ; voyage rapide vers une lanterne allumée seulement ; quartiers', () => {
    const r = room({
        checkpoints: [
            { x: 10, y: 0, z: 0, yaw: 0, name: 'Pont' },
            { x: 40, y: 0, z: 0, yaw: 0, name: 'Moulin' },
        ],
        districts: [{ name: 'Les Prés', x: 20, z: -10, w: 40, d: 20 }],
    });
    const s = createState(r);
    const seen = events(s, r, 2, () => intent({ moveX: 1 }));
    assert.ok(seen.includes('lantern') && s.realm.lit[0]);
    assert.equal(travelTo(s, r, 1), false, 'pas encore allumée');
    Object.assign(s, { x: 40 });
    const later = events(s, r, 0.1);
    assert.ok(later.includes('district') && s.realm.district === 0);
    assert.ok(travelTo(s, r, 0));
    assert.equal(s.x, 10);
});

void test('sauvegarde : la progression revient dans une nouvelle partie, les données abîmées sont ignorées', () => {
    const r = room({
        id: 'essai',
        checkpoints: [{ x: 10, y: 0, z: 0, yaw: 0 }],
        pickups: [
            { kind: 'shard', x: 5, y: 0.6, z: 0 },
            { kind: 'drop', x: 8, y: 0.8, z: 0, objective: 'a' },
        ],
        dwellers: [{ ...pepin, z: 6 }],
        races: [{ name: 'x', start: { x: 50, y: 0, z: 0 }, finish: { x: 60, y: 0, z: 0, radius: 2 }, time: 9 }],
    });
    const s = createState(r);
    run(s, r, T, 2, () => intent({ moveX: 1 }));
    s.realm.flags.push('race:0');
    s.realm.records[0] = 3.5;
    s.realm.dwellers[0]!.stage = 3;
    const saved = JSON.parse(JSON.stringify(snapshot(s, r)));
    const next = createState(r);
    assert.ok(restore(next, r, saved));
    assert.deepEqual(next.taken, [true, true]);
    assert.equal(next.realm.drops, 1);
    assert.equal(next.shards, 1);
    assert.ok(next.realm.lit[0] && next.checkpoint === 0);
    assert.equal(next.realm.records[0], 3.5);
    assert.equal(next.realm.dwellers[0]!.stage, 3);
    const fresh = createState(r);
    assert.equal(restore(fresh, r, { v: 99 } as never), false);
    assert.ok(restore(fresh, r, { v: 1, taken: [-1, 7, 'x'], shards: -5 } as never));
    assert.deepEqual(fresh.taken, [false, false]);
    assert.equal(fresh.shards, 0);
});
