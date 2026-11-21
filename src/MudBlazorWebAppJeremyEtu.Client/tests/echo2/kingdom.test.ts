// Echo v2 : le Royaume des Sources, vérifié sans jouer — échelle, relief, quartiers, objectifs, placement de chaque
// objet (au-dessus d'un sol, jamais dans une boîte ni sous l'eau), lanternes, eau, mécaniques. Les passages, eux, sont
// joués avec la vraie simulation dans kingdom-play.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { heightRange, terrainHeight } from '../../Scripts/echo2/Heightfield.ts';
import { buildKingdomPlan } from '../../Scripts/echo2/Kingdom.ts';
import { kingdomHeight, SITES } from '../../Scripts/echo2/KingdomRelief.ts';
import { placed, top } from './kingdom-player.ts';

const { room, goals } = buildKingdomPlan();
const relief = room.terrain![0]!;
const ground = (x: number, z: number) => terrainHeight(room.terrain, x, z);
const insideBox = (x: number, y: number, z: number) =>
    room.solids.find(
        (b) => !b.live && x > b.x && x < b.x + b.w && z > b.z && z < b.z + b.d && y > b.y && y < b.y + b.h
    );

void test('le royaume : 640 × 640 de relief, des vallées sous l’eau aux sommets de 130', () => {
    assert.ok(relief.w >= 600 && relief.d >= 600);
    const { min, max } = heightRange(relief);
    assert.ok(min <= -7 && max >= 125, `relief de ${min.toFixed(1)} à ${max.toFixed(1)}`);
    assert.ok(kingdomHeight(SITES.peak.x, SITES.peak.z) > 125, 'le Pic');
    assert.ok(Math.abs(kingdomHeight(SITES.tree.x, SITES.tree.z) - 18) < 4, 'plateau du Haut-Bois');
    assert.ok(kingdomHeight(212, -60) < -5, 'le lac');
    // Assez de place pour marcher : la plus grande partie du royaume est en pente marchable (≤ 45°).
    let walk = 0;
    let all = 0;
    for (let x = -280; x <= 280; x += 8)
        for (let z = -280; z <= 280; z += 8) {
            const gx = (ground(x + 1, z) - ground(x - 1, z)) / 2;
            const gz = (ground(x, z + 1) - ground(x, z - 1)) / 2;
            all += 1;
            if (Math.hypot(gx, gz) <= 1) walk += 1;
        }
    assert.ok(walk / all > 0.75, `${((100 * walk) / all).toFixed(0)} % marchable`);
});

void test('les objectifs : au moins 50 Gouttes, de natures variées, dans les huit quartiers', () => {
    assert.ok(goals.length >= 50, `${goals.length} Gouttes`);
    assert.equal(new Set(goals.map((g) => g.id)).size, goals.length, 'identifiants uniques');
    assert.equal(room.objectives!.length, goals.length);
    const natures = new Set(goals.map((g) => g.nature));
    for (const n of [
        'grande',
        'sommet',
        'defi',
        'course',
        'doree',
        'passage',
        'secret',
        'maitrise',
        'quete',
        'enigme',
        'gardien',
    ])
        assert.ok(natures.has(n as never), `nature ${n}`);
    assert.equal(goals.filter((g) => g.nature === 'grande').length, 4, 'quatre Grandes Gouttes');
    const byDistrict = new Map<string, number>();
    for (const g of goals) byDistrict.set(g.district, (byDistrict.get(g.district) ?? 0) + 1);
    assert.equal(byDistrict.size, 8);
    for (const [d, n] of byDistrict) assert.ok(n >= 6, `${d} : ${n}`);
    for (const g of goals) {
        const p = room.pickups![g.pickup]!;
        assert.equal(p.kind, 'drop');
        assert.equal(p.objective, g.id);
    }
    // Les Gouttes d'un défi, d'une course, d'une quête, de l'énigme, du gardien n'apparaissent qu'à leur drapeau.
    for (const g of goals.filter((q) => ['defi', 'course', 'quete', 'enigme', 'gardien'].includes(q.nature)))
        assert.ok(room.pickups![g.pickup]!.after, g.id);
});

void test('chaque objet repose au-dessus d’un sol, hors des boîtes et hors de l’eau', () => {
    for (const p of room.pickups!) {
        if (p.inside !== undefined) continue;
        const g = ground(p.x, p.z);
        const label = `${p.kind} ${p.objective ?? ''} (${p.x.toFixed(1)} ; ${p.y.toFixed(1)} ; ${p.z.toFixed(1)})`;
        assert.ok(p.y >= g + 0.2, `${label} sous le relief`);
        assert.ok(!(g < 0 && p.y < 0.3), `${label} sous l’eau`);
        assert.equal(insideBox(p.x, p.y, p.z), undefined, `${label} dans une boîte`);
    }
    // Chaque Goutte (sauf la faille, au-dessus d'un plateau tournant) a un appui à moins de 1,5 sous elle.
    for (const g of goals) {
        if (g.id === 'grottes-faille') continue;
        const under = Math.max(
            ground(g.x, g.z),
            ...room.solids
                .filter((b) => g.x > b.x && g.x < b.x + b.w && g.z > b.z && g.z < b.z + b.d && top(b) <= g.y)
                .map(top)
        );
        assert.ok(g.y - under < 1.5, `${g.id} : ${(g.y - under).toFixed(2)} au-dessus de son appui`);
    }
});

void test('départ et lanternes : sur la terre ferme, nommées ; seize au moins', () => {
    const cps = room.checkpoints!;
    assert.ok(cps.length >= 16, `${cps.length} lanternes`);
    for (const c of [{ ...room.spawn, name: 'départ' }, ...cps]) {
        const s = placed(room, c.x, c.y + 0.02, c.z);
        assert.equal(s.mode, 'ground', `${c.name}`);
        assert.ok(ground(c.x, c.z) > 0.3 || c.y > 1, `${c.name} au sec`);
        assert.ok(c.name, 'nommée');
    }
});

void test('l’eau ne déborde pas : le bassin haut ne couvre que le bassin, l’eau basse que ce qui est sous 0', () => {
    for (const w of room.water!) {
        const surface = w.y + w.h;
        if (surface < 1) continue;
        let dry = 0;
        let n = 0;
        for (let x = w.x + 1; x < w.x + w.w; x += 2)
            for (let z = w.z + 1; z < w.z + w.d; z += 2) {
                n += 1;
                if (ground(x, z) < surface - 8) dry += 1;
            }
        // Quelques cases seulement au bord de la chute (on y est emporté) : moins de 3 %.
        assert.ok(dry / n < 0.03, `bassin : ${dry} / ${n} cases à pic`);
    }
});

void test('les mécaniques du monde ouvert sont posées : quartiers, courants d’air, câbles, courses, habitants, gardien', () => {
    assert.equal(room.districts!.length, 8);
    assert.ok(room.updrafts!.length >= 4);
    assert.ok(room.cables!.length >= 2);
    assert.ok(room.blooms!.length >= 3);
    assert.ok(room.currents!.length >= 1);
    assert.ok(room.rhythms!.length >= 9);
    assert.equal(room.switches!.length, 4);
    assert.equal(room.doors!.length, 1);
    assert.ok(room.races!.length >= 5);
    assert.ok(room.dwellers!.length >= 7);
    assert.equal(room.guardians!.length, 1);
    // Les objets de quête sont assez nombreux pour chaque quête « rapporter ».
    for (const d of room.dwellers!.filter((q) => q.quest?.kind === 'bring')) {
        const items = room.pickups!.filter((p) => p.kind === 'item' && p.item === d.quest!.item).length;
        assert.ok(items >= d.quest!.count!, `${d.name} : ${items} ${d.quest!.item}`);
    }
    // Les boîtes qui bougent sont toutes marquées vivantes (partition de l'espace).
    for (const r of [...room.rhythms!, ...room.doors!]) assert.ok(room.solids[r.solid]!.live);
    for (const l of room.lives!) assert.ok(room.solids[l.solid]!.live);
    // L'arrivée est dans l'enceinte du sanctuaire, derrière l'arène.
    assert.ok(room.goal && Math.abs(room.goal.y - SITES.sanctum.y) < 0.01);
});
