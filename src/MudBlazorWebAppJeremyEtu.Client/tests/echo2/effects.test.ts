// Echo v2, étape 3 : les effets qui accompagnent les mouvements (poussière, étincelles, vent), sans écran.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createParticles, emitFor, MAX_PARTICLES, stepParticles, type Particles } from '../../Scripts/echo2/Effects.ts';
import { createState } from '../../Scripts/echo2/Sim.ts';
import type { SimEvent } from '../../Scripts/echo2/Types.ts';
import { flatRoom, T } from './helpers.ts';

const alive = (p: Particles) => [...p.life].filter((l) => l > 0).length;
const kinds = (p: Particles) => new Set(p.kind.filter((_, i) => p.life[i]! > 0));

void test('poussière : un anneau au saut, plus large à une réception plus dure, rien pour un petit pas', () => {
    const s = createState(flatRoom());
    const burst = (events: SimEvent[], landSpeed = 0) => {
        const p = createParticles(7);
        s.landSpeed = landSpeed;
        emitFor(p, s, 0, 0, 0, events, T, 0);
        return alive(p);
    };
    assert.ok(burst(['jump']) >= 6);
    assert.equal(burst(['land'], -3), 0, 'petite marche : pas de poussière');
    assert.ok(burst(['land'], -22) > burst(['land'], -8), 'chute plus forte, anneau plus large');
    assert.ok(burst(['poundLand']) > burst(['land'], -22), 'attaque plongeante : le plus grand anneau');
});

void test('pas de course : une bouffée par foulée en pleine course, rien à l’arrêt ni en marchant', () => {
    const s = createState(flatRoom());
    const run = (speed: number) => {
        const p = createParticles(3);
        s.vx = speed;
        for (let i = 0; i < 60; i += 1) emitFor(p, s, 0, 0, 0, [], T, 1 / 60);
        return alive(p);
    };
    assert.equal(run(0), 0);
    assert.equal(run(T.runSpeed * 0.3), 0);
    const steps = run(T.runSpeed);
    assert.ok(steps >= 4 && steps <= 8, `${steps} bouffées en 1 s`);
});

void test('ramassage : étincelles dorées (éclat) ou bleutées et plus nombreuses (souvenir) ; vent en plané', () => {
    const s = createState(flatRoom());
    const p = createParticles(5);
    emitFor(p, s, 0, 0, 0, ['shard'], T, 0);
    assert.deepEqual(kinds(p), new Set(['spark']));
    const q = createParticles(5);
    emitFor(q, s, 0, 0, 0, ['memory'], T, 0);
    assert.ok(alive(q) > alive(p));
    const g = createParticles(5);
    s.mode = 'glide';
    for (let i = 0; i < 60; i += 1) emitFor(g, s, 0, 5, 0, [], T, 1 / 60);
    assert.ok(kinds(g).has('wind') && alive(g) > 5);
});

void test('les particules vivent puis s’éteignent ; le réservoir plein recycle sans dépasser sa taille', () => {
    const s = createState(flatRoom());
    const p = createParticles(9);
    for (let i = 0; i < 40; i += 1) emitFor(p, s, 0, 0, 0, ['poundLand'], T, 0);
    assert.equal(alive(p), MAX_PARTICLES);
    const y0 = p.pos[1]!;
    stepParticles(p, 0.1);
    assert.ok(p.pos[1]! > y0, 'la poussière monte un peu');
    for (let i = 0; i < 120; i += 1) stepParticles(p, 1 / 60);
    assert.equal(alive(p), 0);
});
