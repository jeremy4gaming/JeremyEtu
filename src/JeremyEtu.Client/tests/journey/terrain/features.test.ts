// Rails and updrafts on the generated terrain: rails on a ground that fits, away from dangers; updrafts above the
// chasms; a minimum distance between two asks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { required } from '../../../Scripts/shared/required.ts';
import type { SeededLevel, TerrainLayout } from './helpers.ts';
import {
    F,
    ORIGINAL,
    num,
    actLayout,
    seededLevel,
    rawLevel,
    SEEDS,
    terrainHeight,
    ACT_LENGTH,
    skywayHeight,
} from './helpers.ts';
import { THERMAL_HEIGHT } from '../../../Scripts/journey/features/tuning.ts';

type Features = ReturnType<typeof F.actFeatures>;
type Rail = Features['rails'][number];
type Thermal = Features['thermals'][number];

// Clearance between a rail and the surface (the ground, or the deck of the fork) over its whole length.
function checkRailClearance(level: SeededLevel, rail: Rail, label: string) {
    for (let x = rail.x0; x <= rail.x1; x += 0.5) {
        const ground = terrainHeight(level, x);
        const surface = rail.route === 'skyway' ? skywayHeight(level, x, ground) : ground;
        const clearance = F.railY(rail, x) - num(surface);
        assert.ok(clearance >= 0.7 && clearance <= 3.3, `${label} rail ${rail.id}: ${clearance.toFixed(2)}`);
    }
}

// A rail: its joints, never above a rock, a chasm or the fork, and its clearance.
function checkRail(level: SeededLevel, layout: TerrainLayout, rail: Rail, base: number, prefix: string) {
    assert.ok(rail.x0 - base >= 8 && rail.x1 - base <= 232, `${prefix}: rail seams`);
    // (A deck parapet may pass above a lower-line rock.)
    if (rail.route === 'ground') {
        for (const rock of layout.rocks) assert.ok(rail.x1 < rock.x0 - 2 || rail.x0 > rock.x1 + 2, 'rail over a rock');
    }
    for (const gap of layout.gaps) assert.ok(rail.x1 < gap.x0 || rail.x0 > gap.x1, 'rail over a chasm');
    if (layout.fork) {
        assert.ok(
            rail.x1 < layout.fork.start - 6 || rail.x0 > layout.fork.start + layout.fork.ramp + 4,
            'rail on the fork'
        );
        if (rail.route === 'skyway') assert.ok(rail.x0 >= layout.fork.start + 38 && rail.x1 <= layout.fork.end - 28);
    } else assert.equal(rail.route, 'ground');
    checkRailClearance(level, rail, prefix);
}

const gapUnder = ({ gaps }: TerrainLayout, { center }: Thermal) =>
    gaps.find(({ x0, x1 }) => center > x0 && center < x1);

// An updraft: its joints, never under the deck, and above the chasm when it carries one.
function checkThermal(layout: TerrainLayout, thermal: Thermal, base: number) {
    assert.ok(thermal.x0 - base >= 8 && thermal.x1 - base <= 232);
    if (layout.fork)
        assert.ok(thermal.x1 < layout.fork.start || thermal.x0 > layout.fork.end, 'no deck above a thermal');
    const gap = gapUnder(layout, thermal);
    if (gap) assert.ok(Math.abs(thermal.top - Math.max(gap.lipY0, gap.lipY1) - THERMAL_HEIGHT) < 1e-9);
}

// Two asks of the same act (a rail or an updraft) are at least 40 units apart.
function checkDemandsApart(demands: number[], prefix: string) {
    demands.sort((a, b) => a - b);
    for (let i = 1; i < demands.length; i++) {
        const gap = required(demands[i], 'demands[i]') - required(demands[i - 1], 'demands[i - 1]');
        assert.ok(gap >= 40, `${prefix}: demands apart`);
    }
}

void test('features on seeded terrain: rails on compatible ground clear of hazards, thermals over chasms, demands apart', () => {
    let rails = 0,
        thermals = 0,
        gapThermals = 0;
    for (const id of ORIGINAL) {
        for (const seed of SEEDS) {
            const level = seededLevel(rawLevel(id), seed);
            for (let act = 0; act < 60; act++) {
                const features = F.actFeatures(level, act),
                    layout = actLayout(level, act),
                    base = act * ACT_LENGTH,
                    prefix = `${id} act ${act}`;
                assert.equal(F.actFeatures(level, act), features, 'cached');
                if (act === 0) assert.deepEqual(features, { rails: [], thermals: [] });
                const demands: number[] = [];
                for (const rail of features.rails) {
                    rails++;
                    checkRail(level, layout, rail, base, prefix);
                    if (rail.route === 'ground' && rail.id % 8 !== 1) demands.push(rail.x0);
                }
                for (const thermal of features.thermals) {
                    thermals++;
                    if (gapUnder(layout, thermal)) gapThermals++;
                    checkThermal(layout, thermal, base);
                    demands.push(thermal.x0);
                }
                checkDemandsApart(demands, prefix);
            }
        }
    }
    assert.ok(
        rails > 300 && thermals > 100 && gapThermals > 20,
        `rails ${rails}, thermals ${thermals}, over chasms ${gapThermals}`
    );
});
