// Echo v2, Bois des Sources : le décor solide a des collisions qui suivent sa forme (Woodland.ts, PropShapes.ts).
// Brin bute contre un tronc et contre un rocher, monte d'un saut sur un rocher bas ; rien de solide sur le chemin ;
// le choix des pièces numérisées est déterministe (le rendu et la collision s'accordent).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildForest } from '../../Scripts/echo2/Forest.ts';
import { propCollider, propPlacement } from '../../Scripts/echo2/PropShapes.ts';
import type { Decor, Solid } from '../../Scripts/echo2/Room.ts';
import { createState, IDLE, step } from '../../Scripts/echo2/Sim.ts';
import { DEFAULT_TUNING } from '../../Scripts/echo2/Tuning.ts';
import { RADIUS, type State } from '../../Scripts/echo2/Types.ts';
import { fixtureBoxes, solidOf } from '../../Scripts/echo2/Woodland.ts';
import { intent } from './helpers.ts';

const T = DEFAULT_TUNING;
/** Les objets du parcours posés par buildForest (panneau, lanternes des jalons, arche, vasque). */
const FIXTURES: Decor[] = [
    { type: 'sign', x: 9, y: 0, z: 3.2, rot: -0.3 },
    ...[61, 88, 136].map((x) => ({ type: 'lantern', x, y: x === 61 ? 0 : 9, z: -1.6 })),
    { type: 'arch', x: 200, y: 0.5, z: 0 },
    { type: 'spring', x: 200, y: 0.5, z: 0 },
];
const room = buildForest();
const decor = room.decor ?? [];
const hidden = room.solids.filter((b) => b.kind === 'hidden');
const top = (b: Solid) => b.y + b.h;
const centre = (b: Solid) => ({ x: b.x + b.w / 2, z: b.z + b.d / 2 });

function placed(x: number, y: number, z: number): State {
    const s = createState(room);
    Object.assign(s, { x, y, z });
    step(s, room, IDLE, T);
    return s;
}

/** Les quatre côtés d'une boîte, et un point de départ à `gap` cases de sa face, d'où on y va tout droit. */
function approaches(b: Solid, gap: number) {
    const c = centre(b);
    return [
        { dx: 1, dz: 0, x: b.x - RADIUS - gap, z: c.z },
        { dx: -1, dz: 0, x: b.x + b.w + RADIUS + gap, z: c.z },
        { dx: 0, dz: 1, x: c.x, z: b.z - RADIUS - gap },
        { dx: 0, dz: -1, x: c.x, z: b.z + b.d + RADIUS + gap },
    ];
}

/** Un couloir libre (rien d'autre que `b` entre le départ et sa face, sur la largeur de Brin) et un sol à son pied. */
function freeRun(b: Solid, a: ReturnType<typeof approaches>[number], gap: number, floor: number) {
    const lane: Solid = {
        x: Math.min(a.x, a.x + a.dx * gap) - RADIUS - 0.1,
        z: Math.min(a.z, a.z + a.dz * gap) - RADIUS - 0.1,
        y: floor + 0.05,
        w: Math.abs(a.dx) * gap + RADIUS * 2 + 0.2,
        d: Math.abs(a.dz) * gap + RADIUS * 2 + 0.2,
        h: 3,
    };
    const hit = room.solids.some(
        (o) =>
            o !== b &&
            o.x < lane.x + lane.w &&
            o.x + o.w > lane.x &&
            o.z < lane.z + lane.d &&
            o.z + o.d > lane.z &&
            o.y < lane.y + lane.h &&
            top(o) > lane.y
    );
    if (hit) return null;
    const s = placed(a.x, floor + 0.01, a.z);
    return s.mode === 'ground' && Math.abs(s.y - floor) < 0.02 ? s : null;
}

/** Une décoration solide du type voulu, avec sa boîte et un côté d'où l'approcher. */
function reachable(types: string[], ok: (b: Solid) => boolean = () => true) {
    for (const d of decor.filter((e) => types.includes(e.type))) {
        const box = solidOf(d);
        const b = box && hidden.find((h) => h.x === box.x && h.z === box.z);
        if (!b || !ok(b)) continue;
        for (const a of approaches(b, 2.5)) {
            const s = freeRun(b, a, 2.5, d.y);
            if (s) return { d, b, a, s };
        }
    }
    return null;
}

/** Marche 2 s vers la face : Brin s'y arrête, au sol, sans la traverser. */
function bump(found: NonNullable<ReturnType<typeof reachable>>) {
    const { b, a, s } = found;
    for (let i = 0; i < 240; i += 1) step(s, room, intent({ moveX: a.dx, moveZ: a.dz }), T);
    const c = centre(b);
    const passed = a.dx !== 0 ? (s.x - c.x) * a.dx > 0 : (s.z - c.z) * a.dz > 0;
    assert.ok(!passed, `${found.d.type} en ${c.x.toFixed(1)} ; ${c.z.toFixed(1)} traversé`);
    assert.equal(s.mode, 'ground');
    const gapToFace = a.dx > 0 ? b.x - (s.x + RADIUS) : a.dx < 0 ? s.x - RADIUS - (b.x + b.w) : NaN;
    if (a.dx !== 0) assert.ok(gapToFace > -0.01 && gapToFace < 0.05, `arrêté à ${gapToFace.toFixed(3)} de la face`);
}

void test('le décor solide a ses boîtes : troncs, rochers, souches, blocs, pans de roche, lanternes, arche', () => {
    const solidTypes = ['tree', 'pine', 'birch', 'deadTree', 'rock', 'stump', 'boulder', 'outcrop', 'fallenLog'];
    let boxed = 0;
    for (const d of decor.filter((e) => solidTypes.includes(e.type))) {
        const b = solidOf(d);
        if (!b) continue;
        boxed += 1;
        assert.ok(
            hidden.some((h) => h.x === b.x && h.z === b.z && h.h === b.h),
            `${d.type} en ${d.x.toFixed(1)} sans boîte`
        );
    }
    assert.ok(boxed > 60, `${boxed} objets solides`);
    for (const [x, z] of [
        [61, -1.6],
        [200, 2.2],
        [200, -2.2],
    ] as const)
        assert.ok(
            hidden.some((h) => x > h.x && x < h.x + h.w && z > h.z && z < h.z + h.d),
            `lanterne ou pilier en ${x} ; ${z}`
        );
});

void test('rien de solide sur le chemin, sauf les objets du parcours (panneau, lanternes, arche)', () => {
    const fixed = FIXTURES.flatMap((d) => fixtureBoxes(d));
    const fixture = (b: Solid) => fixed.some((f) => f.x === b.x && f.z === b.z && f.y === b.y);
    for (const b of hidden) {
        if (b.x > 112 && b.x < 117 && b.h > 12) continue; // le tronc de l'arbre géant
        const onPath = b.z < 4.5 && b.z + b.d > -4.5;
        if (onPath) assert.ok(fixture(b), `boîte sur le chemin en ${b.x.toFixed(1)} ; ${b.z.toFixed(1)}`);
    }
});

void test('Brin bute contre un tronc d’arbre et contre un rocher, sans les traverser', () => {
    const trunk = reachable(['tree', 'pine', 'birch']);
    assert.ok(trunk, 'un tronc accessible');
    bump(trunk);
    const rock = reachable(['rock', 'boulder', 'stump', 'outcrop'], (b) => b.y + b.h > 0.7 + Math.max(0, b.y));
    assert.ok(rock, 'un rocher haut accessible');
    bump(rock);
});

void test('Brin monte d’un saut sur un rocher bas, et s’y tient', () => {
    const low = reachable(['rock', 'stump', 'boulder'], (b) => b.h < 1.2 && b.w > 0.8 && b.d > 0.8);
    assert.ok(low, 'un rocher bas accessible');
    const { b, a, s } = low;
    const c = centre(b);
    let jumped = false;
    for (let i = 0; i < 360; i += 1) {
        const near = a.dx !== 0 ? Math.abs(s.x - c.x) < b.w / 2 + 1.2 : Math.abs(s.z - c.z) < b.d / 2 + 1.2;
        const press: boolean = near && !jumped && s.mode === 'ground';
        jumped ||= press;
        const k = Math.hypot(c.x - s.x, c.z - s.z) < 0.3 ? 0 : 1;
        step(s, room, intent({ moveX: a.dx * k, moveZ: a.dz * k, jumpPressed: press, jumpHeld: press }), T);
    }
    assert.equal(s.mode, 'ground');
    assert.ok(
        Math.abs(s.y - top(b)) < 0.02,
        `debout sur le rocher (y = ${s.y.toFixed(2)}, dessus ${top(b).toFixed(2)})`
    );
});

void test('placement des objets numérisés : déterministe, la boîte de collision tient dans la pièce affichée', () => {
    const d: Decor = { type: 'rock', x: 12.3, y: 0, z: -9.1, scale: 1.2, rot: 0.7 };
    assert.deepEqual(propPlacement(d), propPlacement({ ...d }));
    for (const e of decor.filter((x) => ['rock', 'stump', 'boulder', 'outcrop'].includes(x.type))) {
        const p = propPlacement(e)!;
        const b = propCollider(e);
        if (!b) continue;
        assert.ok(b.x >= p.box.x0 - 0.01 && b.x + b.w <= p.box.x1 + 0.01, `${e.type} : largeur`);
        assert.ok(b.z >= p.box.z0 - 0.01 && b.z + b.d <= p.box.z1 + 0.01, `${e.type} : profondeur`);
        assert.ok(top(b) <= p.box.y1 + 0.01, `${e.type} : hauteur`);
    }
});
