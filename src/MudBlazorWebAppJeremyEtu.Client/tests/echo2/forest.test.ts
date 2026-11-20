// Echo v2 : premier niveau « Le Bois des Sources ». Les passages clés sont joués avec la vraie simulation : gué, tronc
// cassé, montée de la falaise, arbre géant, grand plané, Ronceurs, eau, jalons et arrivée.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groundBelow } from '../../Scripts/echo2/Collide.ts';
import { buildForest } from '../../Scripts/echo2/Forest.ts';
import type { Room, Solid } from '../../Scripts/echo2/Room.ts';
import { createState, IDLE, step } from '../../Scripts/echo2/Sim.ts';
import { MAX_HEALTH, type State } from '../../Scripts/echo2/Types.ts';
import { DEFAULT_TUNING } from '../../Scripts/echo2/Tuning.ts';
import { intent } from './helpers.ts';

/** Les réglages du vrai jeu (plané en gardant le bouton de saut). */
const T = DEFAULT_TUNING;

const room = buildForest();
const top = (b: Solid) => b.y + b.h;
const centre = (b: Solid) => ({ x: b.x + b.w / 2, z: b.z + b.d / 2 });
const find = (kind: string, near: [number, number]) =>
    room.solids
        .filter((b) => b.kind === kind)
        .sort(
            (a, b) =>
                Math.hypot(centre(a).x - near[0], centre(a).z - near[1]) -
                Math.hypot(centre(b).x - near[0], centre(b).z - near[1])
        )[0]!;
const on = (s: State, b: Solid) =>
    s.mode === 'ground' &&
    Math.abs(s.y - top(b)) < 0.01 &&
    s.x > b.x - 0.4 &&
    s.x < b.x + b.w + 0.4 &&
    s.z > b.z - 0.4 &&
    s.z < b.z + b.d + 0.4;

function placed(x: number, y: number, z: number, r: Room = room): State {
    const s = createState(r);
    Object.assign(s, { x, y, z });
    step(s, r, IDLE, T);
    return s;
}

/** La boîte qui porte Brin (ses pieds sur son dessus). */
const support = (s: State) =>
    room.solids.find(
        (b) =>
            Math.abs(top(b) - s.y) < 0.02 &&
            s.x > b.x - 0.35 &&
            s.x < b.x + b.w + 0.35 &&
            s.z > b.z - 0.35 &&
            s.z < b.z + b.d + 0.35
    );

/**
 * Un joueur appliqué : il se recale d'abord sur ce qui le porte (au milieu, ou à `from` s'il est donné), puis court
 * vers `to`, saute au bord (bouton gardé `hold` secondes, ou tout le temps pour planer), garde le cap en l'air et se
 * hisse s'il attrape un rebord. Renvoie vrai s'il finit posé sur `target`.
 */
/** Va vers `goal` (une case à la fois) : renvoie vrai une fois arrêté dessus. */
function settleStep(s: State, goal: { x: number; z: number }): boolean {
    const dx = goal.x - s.x;
    const dz = goal.z - s.z;
    const len = Math.hypot(dx, dz) || 1;
    const k = Math.min(1, len);
    step(s, room, intent({ moveX: (dx / len) * k, moveZ: (dz / len) * k }), T);
    return len < 0.3 && Math.hypot(s.vx, s.vz) < 0.5;
}

/** Au sol, faut-il sauter maintenant vers (dx, dz) ? Au bord d'un vide, ou devant un mur, ou sous un rebord. */
function mustJump(s: State, dx: number, dz: number, len: number): boolean {
    const ahead = groundBelow(room, s.x + (dx / len) * 0.5, s.z + (dz / len) * 0.5, s.y + 0.05);
    const fx = s.x + (dx / len) * 0.6;
    const fz = s.z + (dz / len) * 0.6;
    const wall = room.solids.some(
        (b) => fx > b.x && fx < b.x + b.w && fz > b.z && fz < b.z + b.d && b.y < s.y + 3.9 && top(b) > s.y + 0.6
    );
    return ahead < s.y - 0.2 || len < 0.6 || wall;
}

/**
 * Un joueur appliqué : il se recale d'abord sur ce qui le porte (au milieu, s'il est petit), puis court vers `to`,
 * saute au bord (bouton gardé `hold` secondes, ou tout le temps pour planer), garde le cap en l'air et se hisse s'il
 * attrape un rebord. Renvoie vrai s'il finit posé sur `target`.
 */
/** Se recale au milieu de ce qui le porte, si c'est une petite plateforme (pas la cible). */
function settleOn(s: State, target: Solid): void {
    const base = support(s);
    if (!base || base === target || base.w >= 7 || base.d >= 7) return;
    for (let i = 0; i < 600 && !settleStep(s, centre(base)); i += 1);
}

/** Une image vers `to` : saute s'il le faut, garde le bouton `hold` secondes. Renvoie l'image du saut (ou -1). */
function stride(s: State, to: { x: number; z: number }, target: Solid, i: number, jumpedAt: number, hold: number) {
    const dx = to.x - s.x;
    const dz = to.z - s.z;
    const len = Math.hypot(dx, dz) || 1;
    const jump = jumpedAt < 0 && s.mode === 'ground' && !on(s, target) && mustJump(s, dx, dz, len);
    const at = jump ? i : jumpedAt;
    const held = at >= 0 && (i - at) / 120 < hold;
    step(s, room, intent({ moveX: dx / len, moveZ: dz / len, jumpPressed: jump, jumpHeld: jump || held }), T);
    return at;
}

function hop(s: State, to: { x: number; z: number }, target: Solid, opts: { hold?: number; seconds?: number } = {}) {
    settleOn(s, target);
    let jumpedAt = -1;
    for (let i = 0; i < (opts.seconds ?? 6) * 120; i += 1) {
        jumpedAt = stride(s, to, target, i, jumpedAt, opts.hold ?? 0.3);
        if (jumpedAt >= 0 && on(s, target)) return true;
        if (fell(s)) return false;
    }
    return on(s, target);
}

const fell = (s: State) => s.events.includes('respawn') || s.events.includes('splash');

void test('le niveau : départ et jalons sur la terre ferme, chaque objet au-dessus d’un sol, trois souvenirs', () => {
    for (const p of [room.spawn, ...room.checkpoints!]) {
        const s = placed(p.x, p.y + 0.01, p.z);
        assert.equal(s.mode, 'ground', `${p.x} ; ${p.y}`);
    }
    const pickups = room.pickups!;
    assert.equal(pickups.filter((p) => p.kind === 'memory').length, 3);
    assert.ok(pickups.filter((p) => p.kind === 'shard').length >= 60);
    // Les souvenirs reposent au-dessus d'un sol ; les éclats peuvent dessiner un saut au-dessus du vide, mais jamais
    // à plus de 12 cases d’une terre (le grand plané).
    for (const p of pickups.filter((q) => q.kind === 'memory'))
        assert.ok(Number.isFinite(groundBelow(room, p.x, p.z, p.y)), `souvenir ${p.x}`);
    for (const p of pickups) {
        const near = room.solids.some(
            (b) =>
                p.x > b.x - 12 && p.x < b.x + b.w + 12 && p.z > b.z - 12 && p.z < b.z + b.d + 12 && top(b) <= p.y + 0.1
        );
        assert.ok(near, `éclat isolé en ${p.x} ; ${p.y} ; ${p.z}`);
    }
});

void test('le gué : de pierre en pierre puis de nénuphar en nénuphar, jusqu’à l’autre rive', () => {
    const route = [
        find('stone', [33, 0]),
        find('stone', [37, 0.9]),
        find('stone', [41.5, -0.3]),
        find('pad', [45.5, 0.7]),
        find('pad', [49.5, -0.6]),
        find('pad', [53.5, 0.4]),
    ];
    const s = placed(28, 0.01, 0);
    for (const b of route) assert.ok(hop(s, centre(b), b), `pierre ou nénuphar en x = ${centre(b).x}`);
    const bank = room.solids.find((b) => b.kind === 'isle' && b.x === 58)!;
    assert.ok(hop(s, { x: 61, z: 0 }, bank), 'autre rive');
});

void test('le tronc cassé se franchit en courant', () => {
    const s = placed(36, 0.36, -13.9);
    const far = room.solids.find((b) => b.kind === 'log' && b.x === 46)!;
    for (let i = 0; i < 60; i += 1) step(s, room, intent({ moveX: 1 }), T); // élan
    assert.ok(hop(s, { x: 52, z: -13.9 }, far), 'second morceau du tronc');
});

void test('la falaise : par les corniches (3,2 puis 6,2 puis 9), ou par le champignon géant', () => {
    const o1 = find('cliff', [77.7, 9]);
    const o2 = find('cliff', [78.7, 5.6]);
    const plateau = room.solids.find((b) => b.kind === 'cliff' && b.x === 80 && b.z === 1)!;
    const s = placed(74, 0.01, 9);
    assert.ok(hop(s, { x: 78, z: 9 }, o1), 'première corniche');
    assert.ok(hop(s, { x: 78.8, z: 5.5 }, o2), 'seconde corniche');
    assert.ok(hop(s, { x: 82, z: 5.5 }, plateau), 'sommet');

    const spring = placed(76.2, 3, -10.2);
    let apex = 0;
    let bounced = false;
    for (let i = 0; i < 480; i += 1) {
        step(spring, room, intent({ moveX: bounced ? 1 : 0, jumpHeld: bounced }), T);
        bounced ||= spring.events.includes('spring');
        apex = Math.max(apex, spring.y);
    }
    assert.ok(bounced && apex > 10, `champignon géant : sommet ${apex.toFixed(1)}`);
    assert.equal(spring.y, 9, 'posé sur le plateau');
});

void test('l’arbre géant se gravit de branche en branche jusqu’à la couronne (souvenir n° 2)', () => {
    const branches = [
        find('branch', [118.3, -3.5]),
        find('branch', [114, -5]),
        find('branch', [111.8, -1.5]),
        find('branch', [115.2, 1.3]),
        find('crown', [115, -2.5]),
    ];
    const targets = [
        { x: 118.3, z: -4.5 },
        { x: 115.5, z: -5 },
        { x: 112.3, z: -2.5 },
        { x: 114.5, z: 1.2 },
        { x: 115, z: -2.5 },
    ];
    const s = placed(121, 9.01, -4.5);
    branches.forEach((b, i) => assert.ok(hop(s, targets[i]!, b, { hold: 0.4 }), `branche ${i + 1} (dessus ${top(b)})`));
    for (let i = 0; i < 120 && s.memories === 0; i += 1) {
        const dx = 115 - s.x;
        const dz = -2.5 - s.z;
        const len = Math.hypot(dx, dz) || 1;
        step(s, room, intent({ moveX: (dx / len) * 0.4, moveZ: (dz / len) * 0.4 }), T);
    }
    assert.equal(s.memories, 1, 'souvenir de la couronne');
});

void test('le grand plané : de la falaise à l’îlot, puis du champignon de l’îlot jusqu’à l’île de la Source', () => {
    const islet = room.solids.find((b) => b.kind === 'cliff' && b.x === 158)!;
    const s = placed(130, 9.01, 0);
    assert.ok(hop(s, { x: 162, z: -2.5 }, islet, { hold: 99, seconds: 8 }), 'îlot du lac');
    const island = room.solids.find((b) => b.kind === 'isle' && b.x === 184)!;
    // Sur le champignon : rebond, puis planer droit vers l'île.
    Object.assign(s, { x: 162.2, y: 5, z: 0, vx: 0, vy: 0, vz: 0, mode: 'air' });
    let landed = false;
    let bounced = false;
    for (let i = 0; i < 12 * 120 && !landed; i += 1) {
        step(s, room, intent({ moveX: bounced ? 1 : 0, jumpHeld: bounced }), T);
        bounced ||= s.events.includes('spring');
        landed = on(s, island);
        if (s.events.includes('splash')) break;
    }
    assert.ok(landed, `île de la Source (fin en x = ${s.x.toFixed(1)}, y = ${s.y.toFixed(1)})`);
});

void test('Ronceur : sauter dessus l’écrase (rebond) ; le toucher de côté coûte une feuille, avec recul', () => {
    const home = room.foes![0]!;
    const top1 = placed(home.x, 0.01, home.z - 3);
    Object.assign(top1, { x: top1.foes[0]!.x, z: top1.foes[0]!.z, y: 1.6, vx: 0, vz: 0, vy: -6, mode: 'air' });
    let stomped = false;
    for (let i = 0; i < 60; i += 1) {
        step(top1, room, IDLE, T);
        stomped ||= top1.events.includes('stomp');
    }
    assert.ok(stomped && top1.foes[0]!.defeated > 0, 'écrasé');
    assert.equal(top1.health, MAX_HEALTH);

    const side = placed(home.x, 0.01, home.z - 3);
    let hurt = false;
    for (let i = 0; i < 240 && !hurt; i += 1) {
        const f = side.foes[0]!;
        step(side, room, intent({ moveX: Math.sign(f.x - side.x) * 0.5, moveZ: Math.sign(f.z - side.z) }), T);
        hurt = side.events.includes('hurt');
    }
    assert.ok(hurt, 'touché');
    assert.equal(side.health, MAX_HEALTH - 1);
    assert.ok(side.invulnerable > 0 && side.mode === 'air', 'recul et invincibilité');
});

void test('l’eau coûte une feuille et ramène au dernier jalon ; l’arche termine le niveau', () => {
    const s = placed(61, 0.01, 0); // premier jalon
    assert.equal(s.checkpoint, 0);
    Object.assign(s, { x: 45, z: 8, y: -1.5, mode: 'air' });
    step(s, room, IDLE, T);
    assert.ok(s.events.includes('splash'));
    assert.equal(s.health, MAX_HEALTH - 1);
    assert.deepEqual([s.x, s.y, s.z], [61, 0, 0]);

    const end = placed(196, 0.51, 0);
    for (let i = 0; i < 240 && !end.finished; i += 1) step(end, room, intent({ moveX: 1 }), T);
    assert.ok(end.finished, 'arrivée');
});
