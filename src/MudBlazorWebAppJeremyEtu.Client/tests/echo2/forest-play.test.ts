// Echo v2 : le Bois des Sources qui réagit. Joué avec la vraie simulation et les vrais réglages : cosses fragiles et
// coques dures (solides, puis cassées et traversables, éclats qui jaillissent), buissons, défis de la
// fleur-interrupteur réussis à temps (et ratés sinon), tronc flottant qui porte Brin d'une rive à l'autre, radeau de
// la cascade, nénuphars qui s'enfoncent, palier de vie, et chacun des six souvenirs atteint par un joueur-test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { body, overlaps } from '../../Scripts/echo2/Collide.ts';
import { buildForest } from '../../Scripts/echo2/Forest.ts';
import { POP_TIME, SHARDS_PER_LEAF } from '../../Scripts/echo2/Interactive.ts';
import { livePlace } from '../../Scripts/echo2/Living.ts';
import type { Room, Solid } from '../../Scripts/echo2/Room.ts';
import { createState, IDLE, step } from '../../Scripts/echo2/Sim.ts';
import { MAX_HEALTH, type State } from '../../Scripts/echo2/Types.ts';
import { DEFAULT_TUNING } from '../../Scripts/echo2/Tuning.ts';
import { intent } from './helpers.ts';

const T = DEFAULT_TUNING;
const room = buildForest();

function placed(x: number, y: number, z: number, r: Room = room): State {
    const s = createState(r);
    Object.assign(s, { x, y, z });
    step(s, r, IDLE, T);
    return s;
}

const idle = (s: State, seconds: number) => {
    const seen: string[] = [];
    for (let i = 0; i < seconds * 120; i += 1) {
        step(s, room, IDLE, T);
        seen.push(...s.events);
    }
    return seen;
};

/** La cachette la plus proche de (x, z). */
const cacheAt = (x: number, z: number) => {
    const list = room.caches!;
    let best = 0;
    list.forEach((c, i) => {
        if (Math.hypot(c.x - x, c.z - z) < Math.hypot(list[best]!.x - x, list[best]!.z - z)) best = i;
    });
    return best;
};
const lootOf = (cache: number) => room.pickups!.map((p, i) => (p.inside === cache ? i : -1)).filter((i) => i >= 0);
const memoryNear = (x: number, z: number) =>
    room.pickups!.findIndex((p) => p.kind === 'memory' && Math.hypot(p.x - x, p.z - z) < 0.5);

/**
 * Un joueur appliqué qui va chercher l'objet n° `i` : il court vers lui, saute quand il est au-dessus de lui et
 * tout près, garde le bouton de saut en l'air (pour planer) tant qu'il est encore loin. Vrai s'il l'a ramassé.
 */
function chase(s: State, i: number, seconds = 5): boolean {
    const p = room.pickups![i]!;
    for (let n = 0; n < seconds * 120 && !s.taken[i]; n += 1) {
        const dx = p.x - s.x;
        const dz = p.z - s.z;
        const d = Math.hypot(dx, dz) || 1;
        const above = p.y - (s.y + 0.7);
        const grounded = s.mode === 'ground';
        const stuck = Math.hypot(s.vx, s.vz) < 0.5 && d < 2.5;
        const jump = grounded && above > 0.45 && (d < (above > 2.5 ? 1 : 2.2) || stuck);
        const held = jump || (!grounded && (above > -0.3 || d > 1.2));
        const k = Math.min(1, d / 0.5);
        step(s, room, intent({ moveX: (dx / d) * k, moveZ: (dz / d) * k, jumpPressed: jump, jumpHeld: held }), T);
    }
    return s.taken[i]!;
}

/** Marche droit vers (x, z) pendant au plus `seconds` ; vrai une fois arrivé à moins de 0,1. */
function walk(s: State, x: number, z: number, seconds = 4): boolean {
    for (let n = 0; n < seconds * 120; n += 1) {
        const dx = x - s.x;
        const dz = z - s.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.1) return true;
        const k = Math.min(1, d / 0.6) / (d || 1);
        step(s, room, intent({ moveX: dx * k, moveZ: dz * k }), T);
    }
    return false;
}

/** Fait le défi n° k depuis sa fleur : tous les éclats de rosée dans l'ordre. */
function playTrial(k: number, from: [number, number, number]) {
    const tr = room.trials![k]!;
    const s = placed(...from);
    for (let n = 0; n < 240 && s.trials[k]!.left === 0; n += 1) {
        const dx = tr.x - s.x;
        const dz = tr.z - s.z;
        const d = Math.hypot(dx, dz) || 1;
        step(s, room, intent({ moveX: dx / d, moveZ: dz / d }), T);
    }
    assert.ok(s.trials[k]!.left > 0, 'défi lancé en touchant la fleur');
    const start = s.time;
    const dew = room.pickups!.map((p, i) => (p.trial === k ? i : -1)).filter((i) => i >= 0);
    for (const i of dew)
        assert.ok(chase(s, i), `éclat de rosée ${i} (${room.pickups![i]!.x} ; ${room.pickups![i]!.y})`);
    return { s, left: tr.time - (s.time - start) };
}

void test('cosse : on bute dessus, une frappe la casse, ses éclats jaillissent puis se ramassent, on la traverse', () => {
    const c = cacheAt(14, 2.6);
    const s = placed(11, 0.01, 2.6);
    for (let i = 0; i < 120; i += 1) step(s, room, intent({ moveX: 1 }), T);
    assert.ok(s.x < 13.2, `arrêté devant la cosse (x = ${s.x.toFixed(2)})`);
    step(s, room, intent({ moveX: 1, attackPressed: true }), T);
    assert.ok(s.caches[c]!.open > 0 && s.events.includes('break'), 'cassée');
    const loot = lootOf(c);
    assert.equal(loot.length, 3);
    // Pas encore ramassables : ils sont en vol.
    assert.ok(loot.every((i) => !s.taken[i]));
    idle(s, POP_TIME);
    for (const i of loot) assert.ok(chase(s, i, 3), `éclat ${i}`);
    Object.assign(s, { x: 12, z: 2.6 });
    for (let i = 0; i < 240; i += 1) step(s, room, intent({ moveX: 1 }), T);
    assert.ok(s.x > 15, 'plus de collision une fois cassée');
});

void test('cosse : retomber dessus la casse (avec un rebond), une attaque plongeante tout près aussi', () => {
    const c = cacheAt(14, 2.6);
    const s = placed(14, 2.5, 2.6);
    let bounced = false;
    for (let i = 0; i < 120 && !bounced; i += 1) {
        step(s, room, IDLE, T);
        bounced = s.caches[c]!.open > 0 && s.vy > 5;
    }
    assert.ok(bounced, 'cassée par-dessus, Brin rebondit');

    const p = placed(14, 3.5, 4.4);
    step(p, room, intent({ crouchPressed: true, crouchHeld: true }), T);
    let pounded = false;
    for (let i = 0; i < 240 && !pounded; i += 1) {
        step(p, room, intent({ crouchHeld: true }), T);
        pounded = p.events.includes('poundLand');
    }
    assert.ok(pounded && p.caches[c]!.open > 0, 'cassée par l’attaque plongeante');
});

void test('coque : on monte dessus sans la casser ; une attaque plongeante dessus la casse, et Brin retombe', () => {
    const c = cacheAt(18.5, 3.2);
    const shell = room.solids[room.caches![c]!.solid!]!;
    const s = placed(18.5, 2.5, 3.2);
    idle(s, 1);
    assert.equal(s.caches[c]!.open, 0, 'intacte sous les pieds');
    assert.ok(s.mode === 'ground' && Math.abs(s.y - (shell.y + shell.h)) < 1e-9, 'debout dessus');
    // Sauter puis attaque plongeante dessus.
    step(s, room, intent({ jumpPressed: true, jumpHeld: true }), T);
    for (let i = 0; i < 30; i += 1) step(s, room, intent({ jumpHeld: true }), T);
    step(s, room, intent({ crouchPressed: true, crouchHeld: true }), T);
    for (let i = 0; i < 120 && s.caches[c]!.open === 0; i += 1) step(s, room, intent({ crouchHeld: true }), T);
    assert.ok(s.caches[c]!.open > 0, 'cassée');
    idle(s, 1);
    assert.ok(Math.abs(s.y) < 1e-9 && s.mode === 'ground', `retombé au sol (y = ${s.y.toFixed(2)})`);
});

void test('plongeon : il casse la cosse qu’il heurte', () => {
    const c = cacheAt(25, -2.8);
    const s = placed(20, 0.01, -2.8);
    for (let i = 0; i < 40; i += 1) step(s, room, intent({ moveX: 1 }), T);
    step(s, room, intent({ moveX: 1, jumpPressed: true, jumpHeld: true }), T);
    for (let i = 0; i < 8; i += 1) step(s, room, intent({ moveX: 1, jumpHeld: true }), T);
    step(s, room, intent({ moveX: 1, crouchHeld: true, crouchPressed: true, attackPressed: true }), T);
    for (let i = 0; i < 90 && s.caches[c]!.open === 0; i += 1) step(s, room, intent({ moveX: 1, crouchHeld: true }), T);
    assert.ok(s.caches[c]!.open > 0, `cassée (mode ${s.mode})`);
});

void test('buisson : frappé, il frissonne et lâche son éclat (une seule fois)', () => {
    const c = cacheAt(5, 3.3);
    const s = placed(5, 0.01, 2.1);
    s.yaw = 0; // vers +z, face au buisson
    step(s, room, intent({ attackPressed: true }), T);
    let rustled = false;
    for (let i = 0; i < 30; i += 1) {
        rustled ||= s.events.includes('rustle');
        step(s, room, IDLE, T);
    }
    assert.ok(rustled && s.caches[c]!.open > 0);
    const [loot] = lootOf(c);
    const before = s.shards;
    idle(s, POP_TIME);
    assert.ok(chase(s, loot!, 2));
    assert.equal(s.shards, before + 1);
    step(s, room, intent({ attackPressed: true }), T);
    idle(s, 1);
    assert.equal(s.shards, before + 1, 'plus rien la seconde fois');
});

void test('défi de la Clairière : tous les éclats de rosée à temps font apparaître un souvenir', () => {
    const { s, left } = playTrial(0, [4, 0.01, -1]);
    for (let i = 0; i < 4 && !s.trials[0]!.won; i += 1) step(s, room, IDLE, T);
    assert.ok(s.trials[0]!.won, `réussi (il restait ${left.toFixed(1)} s)`);
    assert.ok(left > 2, `de la marge au début du niveau : ${left.toFixed(1)} s`);
    const taken = room.pickups!.filter((p, i) => p.kind === 'shard' && s.taken[i]).length;
    assert.equal(s.shards, taken, 'la rosée ne compte pas parmi les éclats');
    const prize = room.pickups!.findIndex((p) => p.prize === 0);
    assert.ok(!chase(s, prize, 0.3), 'le souvenir n’est pas encore sorti');
    idle(s, 0.7);
    assert.ok(chase(s, prize, 4), 'souvenir du défi');
    assert.equal(s.memories, 1);
});

void test('défi raté : la rosée s’évanouit, la fleur se rouvre, et on peut recommencer', () => {
    const s = placed(4, 0.01, -2.4);
    assert.ok(s.trials[0]!.left > 0);
    const dew = room.pickups!.map((p, i) => (p.trial === 0 ? i : -1)).filter((i) => i >= 0);
    assert.ok(chase(s, dew[0]!), 'un éclat de rosée pris');
    const seen = idle(s, room.trials![0]!.time);
    assert.ok(seen.includes('trialFail') && !s.trials[0]!.won);
    assert.ok(
        dew.every((i) => !s.taken[i]),
        'rosée remise'
    );
    Object.assign(s, { x: room.pickups![dew[0]!]!.x, z: room.pickups![dew[0]!]!.z });
    idle(s, 0.1);
    assert.ok(!s.taken[dew[0]!], 'hors défi, la rosée ne se ramasse pas');
    Object.assign(s, { x: 4, z: -2.4 });
    assert.ok(idle(s, 1.5).includes('trialStart'), 'relancé');
});

void test('défi du Haut-Bois : par le champignon et en planant, un souvenir', () => {
    const { s, left } = playTrial(1, [87, 9.01, -3.2]);
    for (let i = 0; i < 4 && !s.trials[1]!.won; i += 1) step(s, room, IDLE, T);
    assert.ok(s.trials[1]!.won, 'réussi');
    assert.ok(left > 1, `marge : ${left.toFixed(1)} s`);
    const prize = room.pickups!.findIndex((p) => p.prize === 1);
    idle(s, 0.7);
    assert.ok(chase(s, prize, 5), 'souvenir du défi');
});

void test('cosse dorée derrière le champignon géant : un souvenir', () => {
    const c = cacheAt(73.4, -12.6);
    assert.ok(room.caches![c]!.golden);
    const s = placed(71.7, 0.01, -12.6);
    s.yaw = Math.PI / 2;
    step(s, room, intent({ attackPressed: true }), T);
    idle(s, POP_TIME + 0.1);
    const memory = room.pickups!.findIndex((p) => p.inside === c && p.kind === 'memory');
    assert.ok(chase(s, memory, 3));
    assert.equal(s.memories, 1);
});

void test('grotte derrière la chute : par la corniche le long de la paroi, un souvenir', () => {
    // La rive, puis la lisière entre l'eau du bassin et la paroi des corniches (z ≈ 3,8).
    const s = placed(72.5, 0.01, 4.6);
    assert.ok(walk(s, 76.5, 3.8), 'au bord de l’eau');
    assert.ok(walk(s, 79.45, 3.8), 'au pied de la paroi');
    assert.ok(walk(s, 79.45, -1), 'le long de la corniche');
    assert.ok(chase(s, memoryNear(82.5, -1), 3), 'souvenir de la grotte');
    assert.equal(s.health, MAX_HEALTH);
});

void test('îlot à l’écart : rebondir sur le champignon de l’îlot, planer jusqu’au souvenir', () => {
    const s = placed(162.2, 5, 0);
    let bounced = false;
    for (let i = 0; i < 240 && !bounced; i += 1) {
        step(s, room, IDLE, T);
        bounced = s.events.includes('spring');
    }
    assert.ok(bounced);
    assert.ok(chase(s, memoryNear(170, 11), 6), `souvenir de l’îlot (Brin en ${s.x.toFixed(1)} ; ${s.z.toFixed(1)})`);
});

/** La plateforme vivante dont la boîte est de cette sorte, la plus proche de x. */
const liveOf = (kind: Solid['kind'], x: number) => {
    const list = room.lives!.map((l, i) => ({ l, i })).filter(({ l }) => room.solids[l.solid]!.kind === kind);
    return list.sort((a, b) => Math.abs(a.l.home.x - x) - Math.abs(b.l.home.x - x))[0]!;
};

void test('tronc flottant : il porte Brin de la rive ouest à la rive est', () => {
    const { l } = liveOf('drift', 30);
    const log = room.solids[l.solid]!;
    const s = placed(32.5, 0.01, 6);
    assert.equal(s.mode, 'ground');
    let wet = false;
    for (let i = 0; i < 12 * 120; i += 1) {
        step(s, room, IDLE, T);
        wet ||= s.events.includes('splash');
    }
    assert.ok(!wet, 'jamais dans l’eau');
    assert.ok(log.x > 52 && s.x > 54, `emporté (tronc en ${log.x.toFixed(1)}, Brin en ${s.x.toFixed(1)})`);
    for (let i = 0; i < 120; i += 1) step(s, room, intent({ moveX: 1 }), T);
    assert.ok(s.x > 59 && s.y === 0 && s.mode === 'ground', 'sur la rive est');
});

void test('tronc flottant : il pousse Brin qui se tient dans son chemin, sans le traverser', () => {
    const { l } = liveOf('drift', 30);
    const log = room.solids[l.solid]!;
    // Brin sur la rive est, au bout de la course du tronc : il est poussé, jamais dans la boîte.
    const s = placed(57, 0.01, 6);
    for (let i = 0; i < 12 * 120; i += 1) {
        step(s, room, IDLE, T);
        assert.ok(!overlaps(body(s), log), `dans le tronc au pas ${i}`);
    }
});

void test('nénuphar : il s’enfonce doucement sous Brin (sans le noyer), puis remonte', () => {
    const { l, i } = liveOf('pad', 45.5);
    const pad = room.solids[l.solid]!;
    const s = placed(45.5, l.home.y + pad.h + 0.01, 0.7);
    idle(s, 1.5);
    assert.ok(s.lives[i]! > 0.25, `enfoncé de ${s.lives[i]!.toFixed(2)}`);
    assert.ok(Math.abs(s.y - (pad.y + pad.h)) < 1e-9 && s.mode === 'ground' && s.health === MAX_HEALTH);
    Object.assign(s, { x: 61, y: 0, z: 0 });
    idle(s, 1);
    assert.equal(s.lives[i], 0, 'remonté');
});

void test('radeau de la cascade : du bassin jusqu’au sommet de la falaise (9)', () => {
    const { l } = liveOf('raft', 77);
    const s = placed(78, l.home.y + room.solids[l.solid]!.h + 0.01, -4.5);
    assert.equal(s.mode, 'ground');
    idle(s, 8);
    assert.ok(Math.abs(s.y - 9) < 1e-6, `en haut (y = ${s.y.toFixed(2)})`);
    for (let i = 0; i < 120; i += 1) step(s, room, intent({ moveX: 1 }), T);
    assert.ok(s.x > 81 && s.y === 9 && s.mode === 'ground', 'sur le plateau');
});

void test('palier : le 50e éclat rend une feuille de vie', () => {
    const s = placed(4, 0.01, 0);
    Object.assign(s, { shards: SHARDS_PER_LEAF - 1, health: 1 });
    const first = room.pickups!.findIndex((p) => p.kind === 'shard' && p.inside === undefined && p.x > 5);
    let leaf = false;
    for (let i = 0; i < 600 && !s.taken[first]; i += 1) {
        step(s, room, intent({ moveX: 1 }), T);
        leaf ||= s.events.includes('leaf');
    }
    assert.ok(leaf && s.health === 2);
});

void test('six souvenirs, des éclats partout : jamais plus de 10 cases sans rien le long du chemin', () => {
    const pickups = room.pickups!;
    assert.equal(pickups.filter((p) => p.kind === 'memory').length, 6);
    const things = [
        ...pickups.map((p) => p.x),
        ...room.caches!.map((c) => c.x),
        ...room.trials!.map((t) => t.x),
        ...room.lives!.map((l) => l.home.x),
        ...room.foes!.map((f) => f.x),
    ].sort((a, b) => a - b);
    for (let i = 1; i < things.length; i += 1)
        assert.ok(things[i]! - things[i - 1]! <= 10, `vide entre x = ${things[i - 1]} et ${things[i]}`);
});

void test('placements : rien de vivant ni de caché dans un rocher, un arbre ou une autre boîte', () => {
    const own = new Set([...room.lives!.map((l) => l.solid), ...room.caches!.map((c) => c.solid ?? -1)]);
    const fixed = room.solids.filter((_, i) => !own.has(i));
    const inside = (x: number, y: number, z: number) =>
        fixed.find((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h && z > b.z && z < b.z + b.d);
    for (const p of room.pickups!) assert.equal(inside(p.x, p.y, p.z), undefined, `objet en ${p.x} ; ${p.y} ; ${p.z}`);
    for (const c of room.caches!) {
        const box = c.solid === undefined ? { ...body(c), h: 0.8 } : room.solids[c.solid]!;
        assert.equal(
            fixed.find((b) => overlaps(box, b)),
            undefined,
            `${c.kind} en ${c.x} ; ${c.z}`
        );
        const others = room.caches!.filter((o) => o !== c && o.solid !== undefined).map((o) => room.solids[o.solid!]!);
        assert.equal(
            others.find((b) => overlaps(box, b)),
            undefined,
            `${c.kind} sur une autre en ${c.x} ; ${c.z}`
        );
    }
    for (const t of room.trials!)
        assert.equal(
            fixed.find((b) => overlaps(body(t), b)),
            undefined,
            'fleur'
        );
    // Les navettes ne rencontrent rien sur tout leur cycle.
    for (const l of room.lives!) {
        const b = room.solids[l.solid]!;
        const at = { ...b };
        for (let t = 0; t < 40; t += 0.25) {
            livePlace(l, t, 0, at);
            assert.equal(
                fixed.find((f) => overlaps(at, f)),
                undefined,
                `${b.kind} au temps ${t}`
            );
        }
    }
});
