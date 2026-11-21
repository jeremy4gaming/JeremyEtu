// Echo v2 : le relief (champs de hauteurs) et la partition de l'espace. Pentes marchables jusqu'à 45°, murs et
// glissades au-delà, crêtes, bords, grande vitesse, aucune traversée ; mêmes sensations sur le plat ; la grille de
// collisions rend exactement la même simulation que la liste complète.
import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidateBroad, nearSolids, setBroadGrid } from '../../Scripts/echo2/Broad.ts';
import {
    heightAt,
    heightfieldFrom,
    normalAt,
    terrainHeight,
    type Heightfield,
} from '../../Scripts/echo2/Heightfield.ts';
import type { Room, Solid } from '../../Scripts/echo2/Room.ts';
import { createState, groundBelow, type State } from '../../Scripts/echo2/Sim.ts';
import { createGrid, queryGrid } from '../../Scripts/echo2/Spatial.ts';
import { flatRoom, intent, peak, run, runUp, T } from './helpers.ts';

const reliefRoom = (fields: Heightfield[], solids: Solid[] = []): Room => ({
    ...flatRoom(),
    solids,
    terrain: fields,
    spawn: { x: 0, y: terrainHeight(fields, 0, 0), z: 0 },
    killY: -60,
});

/** Rampe selon x : plat jusqu'à x = 0, puis pente de `deg` degrés jusqu'à x = len, puis plateau. */
const ramp = (deg: number, len = 20, cell = 1) =>
    heightfieldFrom(
        { x: -30, z: -20, w: 80, d: 40, cell },
        (x) => Math.tan((deg * Math.PI) / 180) * Math.max(0, Math.min(len, x))
    );

const grounded = (s: State) => ['ground', 'brake', 'crouch', 'slide', 'poundLand'].includes(s.mode);

void test('champ de hauteurs : sommets exacts, bilinéaire entre eux, NaN dehors, normale unitaire', () => {
    const h = heightfieldFrom({ x: 0, z: 0, w: 4, d: 4, cell: 1 }, (x, z) => x * 2 + z);
    assert.equal(h.cols, 5);
    assert.equal(h.rows, 5);
    assert.equal(heightAt(h, 2, 3), 7);
    assert.ok(Math.abs(heightAt(h, 2.5, 3.25) - 8.25) < 1e-6);
    assert.ok(Number.isNaN(heightAt(h, -0.1, 1)));
    assert.ok(Number.isNaN(heightAt(h, 1, 4.1)));
    const n = normalAt(h, 2, 2, { x: 0, y: 0, z: 0 });
    assert.ok(Math.abs(Math.hypot(n.x, n.y, n.z) - 1) < 1e-9);
    assert.ok(n.x < 0 && n.z < 0 && n.y > 0, 'la normale penche à l’opposé de la montée');
    // Pas non multiple de la taille : le dernier sommet tombe sur le bord.
    const odd = heightfieldFrom({ x: 0, z: 0, w: 5, d: 3, cell: 2 }, (x) => x);
    assert.equal(heightAt(odd, 5, 1), 5);
});

void test('plat de relief : les sauts et la course sont ceux du sol en boîtes', () => {
    const flat = reliefRoom([heightfieldFrom({ x: -100, z: -100, w: 300, d: 200, cell: 2 }, () => 0)]);
    const box = flatRoom();
    for (const room of [flat, box]) {
        const s = createState(room);
        runUp(s, room);
        assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - T.runSpeed) < 1e-9);
    }
    const a = peak(createState(flat), flat, T, 1.5, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: true }));
    const b = peak(createState(box), box, T, 1.5, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: true }));
    assert.ok(Math.abs(a - b) < 1e-9, `${a} / ${b}`);
    const s = createState(flat);
    run(s, flat, T, 1.5, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: true }));
    assert.equal(s.mode, 'ground');
    assert.equal(s.y, 0);
});

void test('pente de 30° : on la monte et la descend en courant, collé au sol, à la vitesse du plat', () => {
    const room = reliefRoom([ramp(30)]);
    const s = createState(room);
    let airborne = 0;
    run(s, room, T, 3.5, (st) => {
        if (st.x > 1 && st.x < 19 && !grounded(st)) airborne += 1;
        return intent({ moveX: 1 });
    });
    assert.equal(airborne, 0, 'jamais en l’air en montant');
    assert.ok(s.x > 21, `arrivé en haut (${s.x.toFixed(1)})`);
    assert.ok(Math.abs(s.y - Math.tan(Math.PI / 6) * 20) < 1e-3);
    // Demi-tour et descente : il colle à la pente (pas de petits sauts).
    run(s, room, T, 4, (st) => {
        if (st.x > 1 && st.x < 19 && st.mode === 'air') airborne += 1;
        return intent({ moveX: -1 });
    });
    assert.equal(airborne, 0, 'jamais en l’air en descendant');
    assert.ok(s.x < 0 && Math.abs(s.y) < 1e-6);
});

void test('pente de 44° marchable ; 50° et 60° : un mur pour qui court contre elle', () => {
    const climb = (deg: number) => {
        const room = reliefRoom([ramp(deg, 8)]);
        const s = createState(room);
        run(s, room, T, 3, () => intent({ moveX: 1 }));
        return s;
    };
    const ok = climb(44);
    assert.ok(ok.x > 8, `44° : en haut (${ok.x.toFixed(2)})`);
    for (const deg of [50, 60]) {
        const s = climb(deg);
        assert.ok(s.x < 0.5 && s.y < 0.5, `${deg}° : arrêté au pied (${s.x.toFixed(2)} ; ${s.y.toFixed(2)})`);
    }
});

void test('pente raide : posé dessus, Brin glisse vers le bas sans s’y tenir ni la traverser', () => {
    const room = reliefRoom([ramp(60, 10)]);
    const s = createState(room);
    Object.assign(s, { x: 6, y: Math.tan(Math.PI / 3) * 6 + 2, mode: 'air' });
    let below = 0;
    run(s, room, T, 3, (st) => {
        if (st.y < terrainHeight(room.terrain, st.x, st.z) - 1e-6) below += 1;
        return intent();
    });
    assert.equal(below, 0, 'jamais sous la surface');
    assert.ok(s.x < 0.6, `glissé jusqu’au pied (${s.x.toFixed(2)})`);
    assert.ok(grounded(s), 'posé en bas');
});

void test('creux entre deux pentes raides : jamais coincé, il finit posé et peut sauter', () => {
    const v = heightfieldFrom({ x: -20, z: -20, w: 40, d: 40, cell: 1 }, (x) => Math.abs(x) * 2.5);
    const room = reliefRoom([v]);
    const s = createState(room);
    Object.assign(s, { x: 3, y: 10, mode: 'air' });
    run(s, room, T, 4, () => intent());
    assert.ok(grounded(s), `posé (${s.mode})`);
    run(s, room, T, 0.3, (_, i) => intent({ jumpPressed: i === 0, jumpHeld: true }));
    assert.ok(s.y > 1, 'il saute');
});

void test('crête et bord de falaise : Brin passe la crête collé au sol, quitte le bord du vide en l’air', () => {
    // Une crête à 40° de chaque côté, puis une falaise de relief à pic.
    const h = heightfieldFrom({ x: -20, z: -20, w: 60, d: 40, cell: 0.5 }, (x) =>
        x < 0 ? 0 : x < 6 ? x * 0.84 : x < 12 ? (12 - x) * 0.84 : x < 16 ? 0 : -12
    );
    const room = reliefRoom([h]);
    const s = createState(room);
    let left = false;
    let leftAt = 0;
    run(s, room, T, 4, (st) => {
        if (!left && st.x > 16 && st.mode === 'air') {
            left = true;
            leftAt = st.x;
        }
        return intent({ moveX: 1 });
    });
    assert.ok(left && leftAt < 16.3, `quitte le bord en l’air (${leftAt.toFixed(2)})`);
    assert.ok(s.y < -10, 'tombe au pied de la falaise');
});

void test('grande vitesse : chute maximale, rebond fort, plongeon contre une pente : jamais à travers le relief', () => {
    const bumpy = heightfieldFrom(
        { x: -40, z: -40, w: 80, d: 80, cell: 1 },
        (x, z) => Math.sin(x * 0.7) * 2 + Math.cos(z * 0.5) * 2
    );
    const room = reliefRoom([bumpy]);
    let worst = 0;
    const watch = (st: State) => {
        worst = Math.max(worst, terrainHeight(room.terrain, st.x, st.z) - st.y);
    };
    const fall = createState(room);
    Object.assign(fall, { y: 60, mode: 'air', vy: -60 });
    run(fall, room, T, 2, (st) => (watch(st), intent({ moveX: 1, moveZ: 0.4 })));
    const dive = createState(room);
    runUp(dive, room, 0.8);
    run(
        dive,
        room,
        T,
        2,
        (st, i) => (
            watch(st),
            intent({
                moveX: 1,
                jumpPressed: i === 0,
                jumpHeld: true,
                attackPressed: i === 20,
                crouchHeld: i >= 20 && i < 22,
            })
        )
    );
    const zig = createState(room);
    run(
        zig,
        room,
        T,
        6,
        (st, i) => (
            watch(st),
            intent({ moveX: Math.cos(i / 40), moveZ: Math.sin(i / 40), jumpPressed: i % 60 === 0, jumpHeld: true })
        )
    );
    assert.ok(worst < 1e-6, `pénétration ${worst}`);
});

void test('boîtes et relief : une boîte plus haute porte Brin, le relief plus haut que la boîte aussi', () => {
    const room = reliefRoom([ramp(20)], [{ x: 4, y: 0, z: -2, w: 3, h: 3, d: 4 }]);
    const s = createState(room);
    Object.assign(s, { x: 5.5, y: 6, mode: 'air' });
    run(s, room, T, 1, () => intent());
    assert.equal(s.y, 3, 'sur la boîte');
    Object.assign(s, { x: 15, y: 9, mode: 'air' });
    run(s, room, T, 1, () => intent());
    assert.ok(Math.abs(s.y - terrainHeight(room.terrain, 15, 0)) < 1e-6, 'sur la pente');
    assert.equal(groundBelow(room, 15, 0, 9), terrainHeight(room.terrain, 15, 0), 'l’ombre voit le relief');
});

void test('grille : la requête rend les objets proches, triés, sans doublon ; les très grands toujours', () => {
    const rects = [
        [0, 0, 1, 1],
        [30, 30, 31, 31],
        [-500, -500, 500, 500],
        [5, 5, 20, 6],
    ];
    const g = createGrid(rects.length, 4, (i, r) => {
        [r.x0, r.z0, r.x1, r.z1] = rects[i] as [number, number, number, number];
    });
    assert.deepEqual(queryGrid(g, 0, 0, 2, 2, []), [0, 2]);
    assert.deepEqual(queryGrid(g, 6, 4, 19, 7, [], [1]), [1, 2, 3]);
});

void test('grand monde : 4 000 boîtes, la simulation est identique avec et sans grille', () => {
    const solids: Solid[] = [{ x: -400, y: -4, z: -400, w: 800, h: 4, d: 800 }];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 4000; i += 1)
        solids.push({
            x: rnd() * 200 - 100,
            y: 0,
            z: rnd() * 200 - 100,
            w: 0.5 + rnd() * 3,
            h: rnd() * 3,
            d: 0.5 + rnd() * 3,
        });
    const big: Room = { ...flatRoom(), solids };
    assert.ok(nearSolids(big, 0, 0, 1, 1).length < 60, 'la requête ne rend que les voisines');
    const a = createState(big);
    const input = (_: State, i: number) =>
        intent({ moveX: Math.cos(i / 90), moveZ: Math.sin(i / 70), jumpPressed: i % 50 === 0, jumpHeld: i % 50 < 30 });
    run(a, big, T, 8, input);
    // La même partie en parcourant toutes les boîtes.
    setBroadGrid(false);
    invalidateBroad(big);
    const b = createState(big);
    run(b, big, T, 8, input);
    setBroadGrid(true);
    invalidateBroad(big);
    assert.deepEqual([a.x, a.y, a.z, a.mode], [b.x, b.y, b.z, b.mode]);
    assert.ok(Math.hypot(a.x, a.z) > 5, 'Brin a bougé');
});

void test('relief : step reste rapide sur un champ de 321 × 321 sommets', () => {
    const h = heightfieldFrom(
        { x: -320, z: -320, w: 640, d: 640, cell: 2 },
        (x, z) => Math.sin(x / 30) * 8 + Math.cos(z / 40) * 8
    );
    const room = reliefRoom([h]);
    const s = createState(room);
    const t0 = performance.now();
    run(s, room, T, 20, (_, i) => intent({ moveX: Math.cos(i / 300), moveZ: Math.sin(i / 300) }));
    const ms = performance.now() - t0;
    assert.ok(ms < 1500, `${ms.toFixed(0)} ms pour 2 400 pas`);
});

void test('rendu du relief : tuile collée à la surface de collision, jupe sous le bord, triangles vers le haut', async () => {
    const { tileMesh, TILE } = await import('../../Scripts/echo2/Relief.ts');
    const h = heightfieldFrom({ x: 0, z: 0, w: 40, d: 40, cell: 1 }, (x, z) => Math.sin(x / 5) * 3 + z * 0.2);
    const t = tileMesh(h, 0, 0, 0.5, 1);
    const W = Math.round(TILE / 0.5) + 3;
    assert.equal(t.positions.length / 3, W * W);
    // Un sommet intérieur : exactement la hauteur bilinéaire de la collision.
    const k = (5 * W + 7) * 3;
    const x = t.positions[k]! + t.centerX;
    const z = t.positions[k + 2]! + t.centerZ;
    assert.ok(Math.abs(t.positions[k + 1]! - heightAt(h, x, z)) < 1e-5);
    // L'anneau extérieur descend sous le bord.
    assert.ok(t.positions[1]! < heightAt(h, t.positions[0]! + t.centerX, t.positions[2]! + t.centerZ) - 0.9);
    // Premier triangle : normale vers le haut.
    const p = (i: number) => [t.positions[i * 3]!, t.positions[i * 3 + 1]!, t.positions[i * 3 + 2]!] as const;
    const [a, b, c] = [p(t.indices[W * 6 + 6]!), p(t.indices[W * 6 + 7]!), p(t.indices[W * 6 + 8]!)];
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    assert.ok(ny > 0, `normale ${ny}`);
});
