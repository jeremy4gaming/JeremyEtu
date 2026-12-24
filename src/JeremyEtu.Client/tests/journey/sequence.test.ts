// Continuous biome sequences (sequence.ts): identity with Libre, blend
// continuity at boundaries, levelAt/segmentAt semantics, lengths, per-act content.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSequence, TRANSITION_HALF } from '../../Scripts/journey/sequence.ts';
import { seededLevel, terrainHeight, terrainSlope } from '../../Scripts/journey/terrain.ts';
import {
    ACT_LENGTH,
    skywayHeight,
    worldAct,
    landingRoute,
    biomeKind,
    nextTravelSpeed,
    forkOfAct,
    ZEN_FLOW,
    seedFromString,
} from '../../Scripts/journey/world-sequence.ts';
import { actFeatures, railY } from '../../Scripts/journey/features.ts';
import { CHAPTERS, LEVEL_IDS, chapterById } from '../../Scripts/journey/meta/catalog.ts';
import type { Rail } from '../../Scripts/journey/features.ts';
import type { TravelProfile } from '../../Scripts/journey/world-sequence.ts';
import { required } from '../../Scripts/shared/required.ts';
import { levelIds, readLevel } from './level-files.ts';
import { VOYAGE_FLOW } from '../../Scripts/journey/world-sequence/travel.ts';

const levels = new Map(await Promise.all(levelIds.map(async (id) => [id, await readLevel(id)] as const)));
const voyage = createSequence(CHAPTERS, levels);
const boundaries = voyage.segments.slice(1).map((segment) => segment.start);

void test('sequence: a chapter alone is its own level, to the last bit', () => {
    for (const chapter of CHAPTERS) {
        const id = chapter.levelId,
            single = createSequence([chapter], levels),
            level = required(single.segments[0], id).level;
        const seeded = seededLevel(required(levels.get(id), id), seedFromString(chapter.id), 'voyage');
        for (let x = -3; x < 12 * ACT_LENGTH; x += 0.37) {
            assert.equal(terrainHeight(level, x), terrainHeight(seeded, x), `${id}: the seed is the chapter`);
            assert.equal(single.terrainHeight(x), terrainHeight(level, x), `${id} terrain at ${x}`);
            assert.equal(terrainHeight(single, x), terrainHeight(level, x), `${id} duck-typed terrain at ${x}`);
            assert.equal(single.terrainSlope(x), terrainSlope(level, x), `${id} slope at ${x}`);
            assert.equal(skywayHeight(single, x, 0.5), skywayHeight(level, x, 0.5), `${id} skyway at ${x}`);
            assert.equal(single.levelAt(x), level);
            if (x >= 0) {
                const act = worldAct(id, x),
                    seen = single.actAt(x);
                assert.equal(seen.variant, act.variant);
                assert.equal(seen.index, act.index);
            }
        }
        for (let act = 0; act <= 14; act++)
            assert.deepEqual(actFeatures(single, act), actFeatures(level, act), `${id} act ${act} features`);
        assert.equal(
            landingRoute(single, 100, 6, 4.5, -3, 0, { previousX: 99.9 }),
            landingRoute(level, 100, 6, 4.5, -3, 0, { previousX: 99.9 })
        );
    }
});

void test('sequence: lengths, segment bounds, levelAt and segmentAt around each boundary', () => {
    const acts = CHAPTERS.reduce((sum, chapter) => sum + chapter.acts, 0);
    assert.equal(voyage.length, acts * ACT_LENGTH);
    assert.equal(voyage.segments.length, CHAPTERS.length);
    assert.equal(voyage.segments.at(-1)?.level.id, 'aube-retrouvee');
    assert.deepEqual(
        voyage.segments.map(({ chapter }) => chapter),
        CHAPTERS
    );
    const reused = voyage.segmentAt(10);
    for (const [i, B] of boundaries.entries()) {
        const a = required(voyage.segments[i], `segments[${i}]`),
            b = required(voyage.segments[i + 1], `segments[${i + 1}]`);
        assert.equal(a.end, B);
        assert.equal(voyage.levelAt(B - 0.001), a.level);
        assert.equal(voyage.levelAt(B), b.level);
        let s = voyage.segmentAt(B - TRANSITION_HALF - 1);
        assert.equal(s, reused, 'segmentAt reuses its object');
        assert.ok(s.index === i && s.next === b.level && s.blend === 0);
        s = voyage.segmentAt(B);
        assert.ok(s.index === i && s.level === a.level && s.next === b.level && Math.abs(s.blend - 0.5) < 1e-12);
        assert.equal(voyage.segmentAt(B + TRANSITION_HALF - 1e-6).index, i, 'transition still reported from a');
        s = voyage.segmentAt(B + TRANSITION_HALF);
        assert.ok(s.index === i + 1 && s.level === b.level && s.blend === 0, 'fully entered at B + 48');
        // Blend is monotonic and continuous through the zone.
        let previous = 0;
        for (let x = B - TRANSITION_HALF; x < B + TRANSITION_HALF; x += 0.5) {
            const blend = voyage.segmentAt(x).blend;
            assert.ok(blend >= previous && blend - previous < 0.02, `blend step at ${x}`);
            previous = blend;
        }
        assert.equal(voyage.levelOfAct(b.startAct), b.level);
        assert.equal(voyage.localAct(b.startAct + 1), 1);
    }
    assert.equal(voyage.segmentAt(voyage.length + 5000).level.id, 'aube-retrouvee', 'the last level continues');
    assert.throws(() => createSequence([{ ...chapterById('ch1'), levelId: 'inconnu' }], levels), /inconnu/);
    assert.throws(() => createSequence([], levels));
});

void test('sequence: terrain stays continuous and moderate through every transition; zones avoid the skyway', () => {
    for (const B of boundaries) {
        assert.ok(Math.abs(voyage.terrainHeight(B - 1e-6) - voyage.terrainHeight(B + 1e-6)) < 1e-4, `seam at ${B}`);
        assert.ok(Math.abs(voyage.terrainSlope(B - 0.01) - voyage.terrainSlope(B + 0.01)) < 0.04, `slope seam at ${B}`);
        for (const edge of [B - TRANSITION_HALF, B + TRANSITION_HALF])
            assert.ok(
                Math.abs(voyage.terrainSlope(edge - 0.01) - voyage.terrainSlope(edge + 0.01)) < 0.04,
                `zone edge ${edge}`
            );
        // Forks move per act (Voyage: act-local 56..174), never into a zone.
        for (const act of [B / ACT_LENGTH - 1, B / ACT_LENGTH]) {
            const fork = forkOfAct(voyage, act);
            assert.ok(fork, `Voyage acts always offer a fork (act ${act})`);
            assert.equal(voyage.blendAt(fork.start), 0);
            assert.equal(voyage.blendAt(fork.end), 0);
        }
    }
    let maxSlope = 0;
    for (let x = 0; x < voyage.length; x += 0.4) {
        const step = Math.abs(voyage.terrainHeight(x + 0.001) - voyage.terrainHeight(x - 0.001));
        assert.ok(step < 0.04, `terrain discontinuous at ${x}`);
        maxSlope = Math.max(maxSlope, Math.abs(voyage.terrainSlope(x)));
    }
    assert.ok(maxSlope <= 1.05, `max slope ${maxSlope.toFixed(3)}`);
    // Unjumped lower-line ride across the whole Voyage: per-act time at the speed floor,
    // with the historical passive physics (ZEN_FLOW, a terrain budget) and,
    // with the Voyage profile for a rider who keeps diving (holds, never jumps).
    const floorBudget = (profile: Readonly<TravelProfile>, pumping: boolean) => {
        const dt = 1 / 120,
            floor = new Float64Array(voyage.length / ACT_LENGTH);
        let x = 2,
            speed = 8;
        while (x < voyage.length - 1) {
            const act = Math.floor(x / ACT_LENGTH);
            speed = nextTravelSpeed(speed, voyage.terrainSlope(x), true, dt, pumping, profile);
            x += speed * dt;
            if (speed <= profile.floor + 1e-9) floor[act] = required(floor[act], `floor[${act}]`) + dt;
        }
        return Math.max(...floor);
    };
    const passive = floorBudget(ZEN_FLOW, false),
        pumped = floorBudget(VOYAGE_FLOW, true);
    assert.ok(passive <= 4.5, `worst act at the floor ${passive.toFixed(2)} s`);
    assert.ok(pumped <= 4.5, `pumping rider: worst act at the Voyage floor ${pumped.toFixed(2)} s`);
});

void test('sequence: acts use their own level; chapters are identical whatever the start chapter', () => {
    const fromThird = createSequence(CHAPTERS.slice(2), levels);
    const third = required(voyage.segments[2], 'segments[2]'),
        offset = third.start;
    for (let local = TRANSITION_HALF; local < third.end - third.start - TRANSITION_HALF; local += 1.3) {
        assert.ok(
            Math.abs(fromThird.terrainHeight(local) - voyage.terrainHeight(offset + local)) < 1e-9,
            `terrain at ${local}`
        );
        assert.equal(fromThird.actAt(local).variant, voyage.actAt(offset + local).variant);
    }
    for (let act = 1; act < third.chapter.acts; act++) {
        // The last act's zone B meets the next chapter in both runs, so it is compared too.
        const shape = (rails: readonly Rail[], shift: number) =>
            rails.map((rail) => [rail.x0 + shift, rail.y0.toFixed(9), rail.length, rail.route]);
        assert.deepEqual(
            shape(actFeatures(fromThird, act).rails, offset),
            shape(actFeatures(voyage, third.startAct + act).rails, 0),
            `rails act ${act}`
        );
    }
    // Every act's skyway (its fork, arch and deck gaps) and rails follow
    // that act's own seeded chapter level (segment-local x), over blended ground.
    for (let act = 0; act < voyage.length / ACT_LENGTH; act++) {
        const level = voyage.levelOfAct(act),
            segment = required(voyage.segmentOfAct(act), `segmentOfAct(${act})`);
        for (let x = act * ACT_LENGTH; x < (act + 1) * ACT_LENGTH; x += 7.3) {
            assert.equal(
                skywayHeight(voyage, x, 0.5),
                skywayHeight(level, x - segment.start, 0.5),
                `arch act ${act} at ${x}`
            );
        }
        if (voyage.localAct(act) === 0)
            assert.equal(actFeatures(voyage, act).rails.length, 0, `act ${act}: chapter opening is verb-free`);
        for (const rail of actFeatures(voyage, act).rails) {
            for (let rx = rail.x0; rx <= rail.x1; rx += 0.5) {
                const ground = voyage.terrainHeight(rx);
                const surface = rail.route === 'skyway' ? skywayHeight(voyage, rx, ground) : ground;
                const clearance = railY(rail, rx) - (surface ?? 0);
                assert.ok(
                    clearance >= 0.7 && clearance <= 3.3,
                    `act ${act} rail ${rail.id} clearance ${clearance.toFixed(2)}`
                );
            }
        }
    }
    // Props mix across the zone (both biomes appear), never outside it.
    const B = required(boundaries[0], 'boundaries[0]'),
        kinds = new Set();
    for (let key = 0; key < 200; key++) kinds.add(voyage.pickAt(B, key).level.id);
    assert.equal(kinds.size, 2);
    assert.equal(voyage.pickAt(B - TRANSITION_HALF - 20, 7), voyage.segments[0]);
    assert.equal(
        biomeKind(voyage.actAt(B + 20).level.id),
        biomeKind(required(voyage.segments[1], 'segments[1]').level.id),
        'hero gate after the boundary'
    );
});

void test('aube-retrouvee: finale level with its own dawn palette, difficulty 5, dunes rhythm', () => {
    const finale = levels.get('aube-retrouvee'),
        dunes = levels.get(LEVEL_IDS.dunes);
    assert.ok(finale && dunes);
    assert.equal(finale.name, 'L’aube retrouvée');
    assert.equal(finale.difficulty, 5);
    assert.equal(biomeKind(finale.id), 'desert');
    for (const field of ['skyTop', 'skyBottom', 'distantColor', 'midColor', 'groundColor', 'accentColor'] as const)
        assert.notEqual(finale[field].toLowerCase(), dunes[field].toLowerCase(), `${field} differs from the dunes`);
    const gaps = finale.terrain.slice(1).map((point, i) => point.x - required(finale.terrain[i], `terrain[${i}]`).x);
    assert.ok(
        gaps.every((gap) => gap >= 10 && gap <= 13),
        'rolling dunes every 10–13 u'
    );
});
