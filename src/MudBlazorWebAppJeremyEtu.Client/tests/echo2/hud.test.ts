// Echo v2 : ce que montre le HUD. Éclats et souvenirs ramassés au contact, vie perdue par une chute dans le vide
// (à zéro, Brin se relève vie pleine), et une salle qui en contient (3 souvenirs, chacun posé au-dessus d'un sol).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoom, type Room } from '../../Scripts/echo2/Room.ts';
import { createState, IDLE, step } from '../../Scripts/echo2/Sim.ts';
import { MAX_HEALTH } from '../../Scripts/echo2/Types.ts';
import { flatRoom, intent, run, T } from './helpers.ts';

void test('ramasser : un éclat ou un souvenir au contact, une seule fois', () => {
    const room: Room = {
        ...flatRoom(),
        pickups: [
            { kind: 'shard', x: 1, y: 0.6, z: 0 },
            { kind: 'shard', x: 2, y: 0.6, z: 0 },
            { kind: 'memory', x: 3.5, y: 0.8, z: 0 },
            { kind: 'shard', x: 0, y: 5, z: 0 }, // trop haut : pas ramassé
        ],
    };
    const s = createState(room);
    const events: string[] = [];
    run(s, room, T, 1.5, (st) => {
        events.push(...st.events);
        return intent({ moveX: 1 });
    });
    assert.equal(s.shards, 2);
    assert.equal(s.memories, 1);
    assert.deepEqual(s.taken, [true, true, true, false]);
    assert.equal(events.filter((e) => e === 'shard').length, 2);
    assert.equal(events.filter((e) => e === 'memory').length, 1);
});

void test('vie : une chute dans le vide coûte une feuille ; à zéro, Brin se relève vie pleine', () => {
    const room = flatRoom();
    const s = createState(room);
    assert.equal(s.health, MAX_HEALTH);
    const fall = () => {
        s.y = room.killY - 1;
        step(s, room, IDLE, T);
        return [...s.events];
    };
    assert.ok(fall().includes('hurt'));
    assert.equal(s.health, MAX_HEALTH - 1);
    fall();
    assert.equal(s.health, 1);
    const last = fall();
    assert.ok(last.includes('revive'));
    assert.equal(s.health, MAX_HEALTH);
});

void test('la salle : trois souvenirs et des lignes d’éclats, chacun au-dessus d’un sol', () => {
    const room = buildRoom();
    const pickups = room.pickups ?? [];
    assert.equal(pickups.filter((p) => p.kind === 'memory').length, 3);
    assert.ok(pickups.filter((p) => p.kind === 'shard').length >= 30);
    for (const p of pickups) {
        const below = room.solids.some(
            (b) => p.x >= b.x && p.x <= b.x + b.w && p.z >= b.z && p.z <= b.z + b.d && b.y + b.h <= p.y
        );
        assert.ok(below, `${p.kind} en ${p.x} ; ${p.y} ; ${p.z} : rien dessous`);
    }
});
