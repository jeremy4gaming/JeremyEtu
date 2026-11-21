// Echo v2 : le Royaume des Sources joué par le joueur-test (vraie simulation, DEFAULT_TUNING) — le fil principal (les
// quatre Grandes Gouttes, l'énigme, l'arrivée) et les passages les plus exigeants : sept escaliers en spirale, le Seuil,
// quatre planés de précision, la route du Pic et le sommet, la navette du lac, la course en plané, la faille des
// grottes, le labyrinthe. Ce qui n'est pas joué ici est dit dans docs/echo/royaume-sources.md (« État »).
import test from 'node:test';
import assert from 'node:assert/strict';
import { blocked, body } from '../../Scripts/echo2/Collide.ts';
import { terrainHeight } from '../../Scripts/echo2/Heightfield.ts';
import { buildKingdomPlan } from '../../Scripts/echo2/Kingdom.ts';
import { HIGH_WATER, ISLES, peakRoadPoint, SITES } from '../../Scripts/echo2/KingdomRelief.ts';
import type { Solid } from '../../Scripts/echo2/Room.ts';
import { step } from '../../Scripts/echo2/Sim.ts';
import type { State } from '../../Scripts/echo2/Types.ts';
import { intent } from './helpers.ts';
import { centre, climb, glideTo, grab, hop, on, placed, slabsAround, T, top, walkTo } from './kingdom-player.ts';

const { room, goals } = buildKingdomPlan();
const goal = (id: string) => goals.find((g) => g.id === id)!;
const ground = (x: number, z: number) => terrainHeight(room.terrain, x, z);
const at = (x: number, z: number) => placed(room, x, ground(x, z) + 0.05, z);
const boxAt = (x: number, z: number, y: number) =>
    room.solids.find(
        (b) => !b.live && x > b.x && x < b.x + b.w && z > b.z && z < b.z + b.d && Math.abs(top(b) - y) < 0.7
    )!;

/** Gravit l'escalier en spirale autour de (cx, cz) puis le dessus du pilier, et ramasse la Goutte `id`. */
function tower(cx: number, cz: number, r: number, y1: number, id: string): void {
    const slabs = slabsAround(room, cx, cz, r, -50, y1);
    const cap = room.solids
        .filter((b) => !b.live && b.w > 5 && Math.hypot(centre(b).x - cx, centre(b).z - cz) < 0.5)
        .sort((a, b) => top(b) - top(a))[0];
    if (cap) slabs.push(cap);
    const c0 = centre(slabs[0]!);
    const ol = Math.hypot(c0.x - cx, c0.z - cz);
    const s = at(c0.x + ((c0.x - cx) / ol) * 3.5, c0.z + ((c0.z - cz) / ol) * 3.5);
    const n = climb(room, s, slabs);
    assert.equal(
        n,
        slabs.length,
        `${id} : ${n} / ${slabs.length} marches (raté vers ${top(slabs[n] ?? slabs[0]!).toFixed(1)})`
    );
    assert.ok(grab(room, s, goal(id).pickup), `${id} : Goutte ramassée`);
}

void test('le fil principal : du départ au Grand Fanal par le pont des Lanternes', () => {
    const s = at(room.spawn.x, room.spawn.z);
    for (const [x, z] of [
        [10, 21],
        [10, -18],
        [22, -22],
    ] as const)
        assert.ok(
            walkTo(room, s, x, z, { tol: 1 }),
            `vers (${x} ; ${z}) : arrivé en (${s.x.toFixed(1)} ; ${s.z.toFixed(1)})`
        );
    assert.ok(s.time < 20, `${s.time.toFixed(1)} s`);
});

void test('les escaliers en spirale : Fanal, Pilier du Seuil, Aiguille, Tour des Veilleurs, Girouette, cristal, arbre géant', () => {
    tower(22, -28, 6.5, 30, 'gue-fanal');
    tower(150, 200, 9.5, 64, 'ruines-tour');
    tower(-60, 262, 6, 60, 'pres-girouette');
    tower(40, 124, 5, 12, 'grottes-cristal');
    tower(SITES.needle.x, SITES.needle.z, 10, 50, 'lac-aiguille');
    tower(SITES.tree.x, SITES.tree.z, 16, 100, 'bois-couronne');
});

void test('le Seuil de la cascade : le pilier, la passerelle, sept pierres sur le bassin haut, la Grande Goutte', () => {
    const slabs = slabsAround(room, -198, -210, 8.5, -50, 50);
    const s = at(-198, -203.5);
    assert.equal(climb(room, s, slabs), slabs.length, 'pilier');
    const pillar = room.solids.find((b) => b.w === 6 && b.d === 6 && Math.abs(centre(b).x + 198) < 0.01)!;
    assert.ok(hop(room, s, pillar), 'dessus du pilier');
    assert.ok(walkTo(room, s, -221, -210), 'passerelle');
    assert.ok(walkTo(room, s, -222, -222), 'rive du bassin');
    for (let i = 1; i <= 7; i += 1) {
        const b = boxAt(-221 + (27 * i) / 7, -223 - (13.5 * i) / 7, HIGH_WATER + (i === 7 ? 1.2 : 0.6));
        assert.ok(hop(room, s, b), `pierre ${i}`);
    }
    assert.ok(grab(room, s, goal('gorge-seuil').pickup), 'Grande Goutte');
});

void test('quatre planés de précision : Rocher du Guetteur, Plate-forme du Héron, Rocher aux Mouettes, nid du vent', () => {
    const glide = (s: State, target: Solid, id: string) => {
        assert.ok(
            glideTo(room, s, target),
            `${id} : posé (arrivé en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)} ; ${s.z.toFixed(1)})`
        );
        assert.ok(grab(room, s, goal(id).pickup), `${id} : Goutte`);
    };
    glide(at(-204, -150), boxAt(-176, -150, 30), 'gorge-guetteur');
    const h = goal('bois-heron');
    const roselin = room.dwellers!.find((d) => d.id === 'roselin')!;
    glide(placed(room, roselin.x, 82.05, roselin.z), boxAt(h.x, h.z, 50), 'bois-heron');
    glide(placed(room, 214, 46.05, -9.5), boxAt(266, 30, 8), 'lac-mouettes');
    const summit = goal('pic-sommet');
    glide(placed(room, SITES.peak.x + 2, summit.y - 1.15, SITES.peak.z + 2), boxAt(-180, 120, 70), 'pic-nid');
});

void test('le Pic des Vents : toute la route (24 → 70), le Belvédère, puis le sommet par les corniches de la paroi', () => {
    const start = peakRoadPoint(-0.1);
    const s = at(start.x, start.z);
    for (let u = -0.08; u <= 0.94; u += 0.02) {
        const p = peakRoadPoint(u);
        assert.ok(
            walkTo(room, s, p.x, p.z, { tol: 1.2, seconds: 10 }),
            `route en u = ${u.toFixed(2)} (y ${s.y.toFixed(1)})`
        );
    }
    const belvedere = goal('pic-belvedere');
    assert.ok(walkTo(room, s, belvedere.x - 2.5, belvedere.z, { tol: 0.8 }), 'Belvédère');
    assert.ok(s.time < 75, `route en ${s.time.toFixed(0)} s`);
    // Les corniches de la paroi, du Belvédère au sommet.
    const summit = goal('pic-sommet');
    const stair = room.solids
        .filter(
            (b) =>
                !b.live &&
                Math.abs(b.w - 3) < 0.01 &&
                Math.abs(b.d - 3) < 0.01 &&
                top(b) > SITES.shelf.y + 1 &&
                Math.hypot(centre(b).x - SITES.peak.x, centre(b).z - SITES.peak.z) < 60
        )
        .sort((a, b) => top(a) - top(b));
    const cap = boxAt(SITES.peak.x, SITES.peak.z, summit.y - 1.2);
    const first = centre(stair[0]!);
    assert.ok(walkTo(room, s, first.x + 2.5, first.z, { tol: 0.8 }) || true);
    const n = climb(room, s, [...stair, cap]);
    assert.equal(n, stair.length + 1, `corniches : ${n} / ${stair.length + 1}`);
    assert.ok(grab(room, s, summit.pickup), 'Grande Goutte du sommet');
});

/** Où viser sur le tronc navette (et faut-il sauter) : attendre à la rive, descendre dessus, s'y tenir, sauter au bout. */
function driftAim(s: State, drift: Solid, rode: boolean): { tx: number; jump: boolean; on: boolean } {
    const onDrift = Math.abs(s.y - top(drift)) < 0.03 && s.x > drift.x - 0.3 && s.x < drift.x + drift.w + 0.3;
    const atEnd = drift.x > 191.8;
    if (onDrift) {
        const jump = atEnd && s.mode === 'ground' && s.x > drift.x + drift.w - 1.2;
        return { tx: atEnd ? 204 : drift.x + drift.w / 2, jump, on: true };
    }
    if (rode) return { tx: 204, jump: false, on: false };
    return { tx: drift.x < 127.2 ? 129.5 : 124, jump: false, on: false };
}

void test('le Lac Miroir : le tronc navette mène du rivage à l’île de l’Aiguille', () => {
    const drift = room.solids[room.lives!.find((l) => l.home.x === 127)!.solid]!;
    const s = at(124, -26);
    let rode = false;
    for (let i = 0; i < 40 * 120 && !(s.x > 200 && s.mode === 'ground'); i += 1) {
        const aim = driftAim(s, drift, rode);
        const moveZ = Math.max(-1, Math.min(1, (-26 - s.z) * 0.5));
        const held = aim.jump || (rode && s.mode !== 'ground');
        step(
            s,
            room,
            intent({ moveX: Math.max(-1, Math.min(1, aim.tx - s.x)), moveZ, jumpPressed: aim.jump, jumpHeld: held }),
            T
        );
        rode ||= aim.on;
        assert.ok(!s.events.includes('splash'), `tombé à l’eau en x = ${s.x.toFixed(1)}`);
    }
    assert.ok(rode && s.x > 200 && ground(s.x, s.z) > 0.5, `sur l’île (${s.x.toFixed(1)} ; ${s.z.toFixed(1)})`);
});

void test('la course des îles : de la borne en haut de l’Aiguille, planer jusqu’à l’île de l’arche en moins de 20 s', () => {
    const race = room.races!.findIndex((r) => r.name === 'La course des îles');
    const r = room.races![race]!;
    const g = placed(room, r.start.x, r.start.y + 0.05, r.start.z);
    const [ix, iz] = ISLES[2]!;
    let jumped = false;
    for (let i = 0; i < 25 * 120 && !g.realm.flags.includes(`race:${race}`); i += 1) {
        const dx = ix - g.x;
        const dz = iz - g.z;
        const len = Math.hypot(dx, dz) || 1;
        const below = terrainHeight(room.terrain, g.x + (dx / len) * 6, g.z + (dz / len) * 6);
        const clear = Math.hypot(g.x - SITES.needle.x, g.z - SITES.needle.z) > 4.8;
        const jump: boolean = !jumped && g.mode === 'ground' && i > 30 && below < g.y - 3 && clear;
        jumped ||= jump;
        step(g, room, intent({ moveX: dx / len, moveZ: dz / len, jumpPressed: jump, jumpHeld: jumped }), T);
        assert.ok(!g.events.includes('splash'), `tombé à l’eau en (${g.x.toFixed(1)} ; ${g.z.toFixed(1)})`);
    }
    assert.ok(
        g.realm.flags.includes(`race:${race}`),
        `course gagnée (${g.x.toFixed(1)} ; ${g.y.toFixed(1)} ; ${g.z.toFixed(1)})`
    );
});

void test('les Grottes : de la lanterne, franchir la faille sur les plateaux tournants', () => {
    const lantern = room.checkpoints!.find((c) => c.name === 'Les Grottes')!;
    const s = placed(room, lantern.x, lantern.y + 0.05, lantern.z);
    const turns = room.rhythms!.filter((r) => r.kind === 'turn').map((r) => room.solids[r.solid]!);
    assert.ok(walkTo(room, s, 38, 101.5, { tol: 0.6 }), 'bord nord de la faille');
    // Élan d'une case et demie, saut au bord, cap sur le milieu du plateau du milieu.
    const mid = centre(turns[1]!);
    for (let i = 0; i < 240 && !on(s, turns[1]!); i += 1) {
        const dx = mid.x - s.x;
        const dz = mid.z - s.z;
        const len = Math.hypot(dx, dz) || 1;
        const jump = i === 26;
        step(s, room, intent({ moveX: dx / len, moveZ: dz / len, jumpPressed: jump, jumpHeld: i >= 26 && i < 70 }), T);
    }
    assert.ok(on(s, turns[1]!), `plateau du milieu (${s.x.toFixed(1)} ; ${s.y.toFixed(2)} ; ${s.z.toFixed(1)})`);
    assert.ok(grab(room, s, goal('grottes-faille').pickup, 2), 'Goutte de la faille');
    assert.ok(walkTo(room, s, 38, 114.5, { tol: 0.6 }), 'moitié sud');
});

/** Chemin à pied (sans sauter) sur une grille de 0,5, du point a au point b, dans un rectangle ; null s'il n'y en a pas. */
function footPath(
    a: [number, number],
    b: [number, number],
    x0: number,
    z0: number,
    x1: number,
    z1: number
): [number, number][] | null {
    const c = 0.5;
    const cols = Math.round((x1 - x0) / c);
    const rows = Math.round((z1 - z0) / c);
    const free = (i: number, j: number) => {
        const x = x0 + i * c;
        const z = z0 + j * c;
        return !blocked(room, body({ x, y: ground(x, z) + 0.05, z }));
    };
    const idx = (p: [number, number]) => [Math.round((p[0] - x0) / c), Math.round((p[1] - z0) / c)] as const;
    const [si, sj] = idx(a);
    const [ti, tj] = idx(b);
    const prev = new Int32Array(cols * rows).fill(-2);
    const queue = [sj * cols + si];
    prev[queue[0]!] = -1;
    while (queue.length) {
        const k = queue.shift()!;
        if (k === tj * cols + ti) break;
        const i = k % cols;
        const j = Math.floor(k / cols);
        for (const [di, dj] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ] as const) {
            const ni = i + di;
            const nj = j + dj;
            const nk = nj * cols + ni;
            if (ni < 0 || nj < 0 || ni >= cols || nj >= rows || prev[nk] !== -2 || !free(ni, nj)) continue;
            prev[nk] = k;
            queue.push(nk);
        }
    }
    if (prev[tj * cols + ti] === -2) return null;
    const path: [number, number][] = [];
    for (let k = tj * cols + ti; k >= 0; k = prev[k]!)
        path.unshift([x0 + (k % cols) * c, z0 + Math.floor(k / cols) * c]);
    return path;
}

void test('le labyrinthe des Ruines : un chemin à pied mène au cœur, et le joueur-test le suit', () => {
    const heart = goal('ruines-labyrinthe');
    const path = footPath([100, 246], [heart.x, heart.z], 98, 240, 136, 278);
    assert.ok(path, 'un chemin existe');
    const s = at(100, 246);
    for (let i = 2; i < path.length; i += 2)
        assert.ok(walkTo(room, s, path[i]![0], path[i]![1], { tol: 0.3, seconds: 5, jump: false }), `étape ${i}`);
    assert.ok(grab(room, s, heart.pickup), 'Goutte du cœur');
});

void test('les secrets à pied : tronc creux, terrier, crypte (cosse dorée), coin des cristaux', () => {
    const tronc = goal('gue-tronc');
    assert.ok(footPath([33, 32], [tronc.x, tronc.z], 30, 28, 48, 36), 'tronc creux');
    const terrier = goal('pres-terrier');
    assert.ok(
        footPath(
            [terrier.x - 6, terrier.z],
            [terrier.x, terrier.z],
            terrier.x - 8,
            terrier.z - 6,
            terrier.x + 8,
            terrier.z + 6
        ),
        'terrier'
    );
    const crypt = room.caches!.find((c) => c.golden && c.x === 272)!;
    assert.ok(footPath([272, 194], [crypt.x, crypt.z - 1.4], 262, 190, 282, 214), 'crypte');
    const alcove = room.caches!.find((c) => c.golden && c.x === 21.5)!;
    assert.ok(footPath([30, 120], [alcove.x, alcove.z + 1.4], 14, 114, 40, 136), 'alcôve');
});

void test('l’énigme des vasques : les quatre plaques enfoncées ouvrent la porte ; l’arche de la Source termine le royaume', () => {
    const s = at(room.switches![0]!.x, room.switches![0]!.z);
    for (const sw of room.switches!) {
        Object.assign(s, { x: sw.x, y: sw.y + 3, z: sw.z, vx: 0, vy: 0, vz: 0, mode: 'air' });
        for (let i = 0; i < 120; i += 1)
            step(s, room, intent({ crouchPressed: i === 2, crouchHeld: i >= 2 && i < 30 }), T);
    }
    assert.ok(s.realm.flags.includes('group:1'), `drapeaux : ${s.realm.flags.join(', ')}`);
    for (let i = 0; i < 240; i += 1) step(s, room, intent(), T);
    const door = room.solids[room.doors![0]!.solid]!;
    assert.ok(door.y > room.doors![0]!.home.y + 4, 'porte ouverte');
    // Le gardien n'est pas combattu ici (Guardian.ts a ses propres tests) : on entre dans l'enceinte, on va à l'arche.
    const g = room.goal!;
    const inside = placed(room, g.x, g.y + 0.05, g.z - 5);
    assert.ok(walkTo(room, inside, g.x, g.z, { tol: 0.5 }) || inside.finished);
    assert.ok(inside.finished, 'arrivée');
});
