// Voyage with fixed chapter seeds: stable, continuous and gentle, and each memory can be reached.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TrackRoute } from '../../../Scripts/journey/run-mode.ts';
import { required } from '../../../Scripts/shared/required.ts';
import type { Surface } from './helpers.ts';
import {
    F,
    S,
    IDS,
    actLayout,
    rawLevel,
    FOOT,
    slopeOf,
    createSequence,
    TRANSITION_HALF,
    CHAPTERS,
    ACT_LENGTH,
    forkOfAct,
    skywayHeight,
    launchVelocity,
    launchSpeed,
} from './helpers.ts';
import type { PlacedMemory } from '../../../Scripts/journey/story/types.ts';
import { cadenceArc, wingLine } from '../../../Scripts/journey/story/lines.ts';
import { chargedReach } from '../../../Scripts/journey/story/crest.ts';
import { CADENCE_MEMORY_AFTER, MEMORY_REACH_X } from '../../../Scripts/journey/story/constants.ts';

void test('Voyage on fixed chapter seeds: stable, continuous, gentle; every memory reachable on its line', () => {
    const levels = new Map(IDS.map((id) => [id, rawLevel(id)]));
    const voyage = createSequence(CHAPTERS, levels);
    const again = createSequence(CHAPTERS, levels);
    const fromThird = createSequence(CHAPTERS.slice(2), levels);
    assert.ok(voyage.segments.every((segment) => segment.level.plan && segment.level.mode === 'voyage'));
    for (let x = 0; x < voyage.length; x += 5.3) assert.equal(voyage.terrainHeight(x), again.terrainHeight(x));
    const third = required(voyage.segments[2], 'voyage.segments[2]');
    for (let local = 0; local < third.end - third.start - TRANSITION_HALF; local += 3.1) {
        if (local < TRANSITION_HALF) continue;
        assert.ok(Math.abs(fromThird.terrainHeight(local) - voyage.terrainHeight(third.start + local)) < 1e-9);
    }
    // Layout queries through the sequence are the segment level's, shifted.
    for (let act = 0; act < voyage.length / ACT_LENGTH; act++) {
        const segment = required(voyage.segmentOfAct(act), `segmentOfAct(${act})`),
            inner = actLayout(segment.level, act - segment.startAct),
            outer = actLayout(voyage, act);
        assert.ok(outer.fork && inner.fork);
        assert.equal(outer.fork.start, inner.fork.start + segment.start);
        assert.equal(outer.rocks.length, inner.rocks.length);
        for (const [i, rock] of outer.rocks.entries())
            assert.equal(rock.x, required(inner.rocks[i], 'inner.rocks[i]').x + segment.start);
        assert.equal(outer.gaps.length, 0, 'no chasm in Voyage');
    }
    const world = {
        ground: (x: number) => voyage.terrainHeight(x),
        deck: (x: number) => skywayHeight(voyage, x, voyage.terrainHeight(x)),
        features: (act: number) => F.actFeatures(voyage, act),
        fork: (act: number) => forkOfAct(voyage, act),
    };
    const story = S.buildStory(voyage.segments, world);
    const memories = story.chapters.flatMap((chapter) => chapter.memories);
    assert.equal(memories.length, 15);
    const hop = (memory: PlacedMemory, surface: Surface, speed: number, charge: number, route: TrackRoute) => {
        for (let x0 = memory.x - 30; x0 < memory.x - 1; x0 += 0.25) {
            const slope = slopeOf(surface, x0),
                vy = launchVelocity(speed, slope, charge),
                v = launchSpeed(speed, charge);
            const y0 = surface(x0) + FOOT;
            for (let x = memory.x - MEMORY_REACH_X; x <= memory.x + MEMORY_REACH_X; x += 0.05) {
                const t = (x - x0) / v;
                if (t > 0 && S.memoryReach(memory, x, y0 + vy * t - 10 * t * t, route)) return true;
            }
        }
        return false;
    };
    const featuresAt = ({ x }: PlacedMemory) => F.actFeatures(voyage, Math.floor(x / ACT_LENGTH));
    const kinds = new Set();
    for (const memory of memories) {
        kinds.add(memory.kind);
        const ground = world.ground(memory.x);
        assert.equal(S.memoryReach(memory, memory.x, ground + FOOT, 'ground'), false, `${memory.id}: riding misses`);
        if (memory.kind === 'skyway') {
            const deck: Surface = (x) => world.deck(x) ?? world.ground(x);
            assert.equal(S.memoryReach(memory, memory.x, deck(memory.x) + FOOT, 'skyway'), false);
            assert.ok(hop(memory, deck, 11, 0, 'skyway'), `${memory.id}: deck hop`);
        } else if (memory.kind === 'crest') {
            assert.ok(chargedReach(world.ground, memory, 11), `${memory.id}: charged jump`);
            assert.equal(chargedReach(world.ground, memory, 11, 0), false, `${memory.id}: tap misses`);
        } else if (memory.kind === 'cadence') {
            const rail = featuresAt(memory).rails.find(
                ({ x1, route }) => x1 + CADENCE_MEMORY_AFTER === memory.x && route === memory.route
            );
            assert.ok(rail && S.memoryReach(memory, memory.x, cadenceArc(rail, memory.x), rail.route), memory.id);
        } else {
            const thermal = featuresAt(memory).thermals.find(({ x0, x1 }) => memory.x > x0 && memory.x < x1);
            assert.ok(thermal);
            const line = wingLine(world, thermal, memory.x);
            assert.ok(line !== null && S.memoryReach(memory, memory.x, line, 'ground'), `${memory.id}: wing line`);
        }
    }
    assert.ok(kinds.size >= 3, [...kinds].join(','));
});
