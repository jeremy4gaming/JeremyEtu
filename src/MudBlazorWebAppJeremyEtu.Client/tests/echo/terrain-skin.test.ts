import test from 'node:test';
import assert from 'node:assert/strict';
import { groundRuns, runContour, STEP_SMOOTH } from '../../Scripts/echo/game/TerrainSkin.ts';
import type { SkinPlatform } from '../../Scripts/echo/game/TerrainSkin.ts';
import { required } from '../../Scripts/shared/required.ts';

type TestPlatform = SkinPlatform & { id: string };

const ground = (id: string, x: number, w: number, top: number): TestPlatform => ({
    id,
    kind: 'ground',
    x,
    w,
    y: top - 8,
    h: 8,
});

void test('touching static ground rectangles form one run; gaps, ledges and moving ones do not', () => {
    const platforms: TestPlatform[] = [
        ground('a', 0, 10, 0),
        ground('b', 10, 10, 0.35),
        ground('c', 25, 5, 0),
        { id: 'l', kind: 'ledge', x: 3, w: 4, y: 3, h: 0.4, oneWay: true },
        { ...ground('m', 40, 4, 0), motion: {} },
    ];
    const runs = groundRuns(platforms) as TestPlatform[][];
    assert.deepEqual(
        runs.map((run) => run.map((p) => p.id)),
        [['a', 'b'], ['c']]
    );
});

void test('small steps melt into a continuous ramp, the walking height stays within half the step of the collision top', () => {
    const run = [ground('a', 0, 8, 0), ground('b', 8, 8, 0.35)];
    const points = runContour(run);
    for (let index = 1; index < points.length; index++) {
        const current = required(points[index], 'points[index]');
        const previous = required(points[index - 1], 'points[index - 1]');
        assert.ok(current.x >= previous.x, 'monotonic x');
    }
    const at = (x: number) => {
        for (let i = 1; i < points.length; i++) {
            const n = required(points[i], 'points[i]');
            if (n.x >= x) {
                const p = required(points[i - 1], 'points[i - 1]');
                return p.y + (n.y - p.y) * ((x - p.x) / (n.x - p.x || 1));
            }
        }
        return NaN;
    };
    assert.ok(
        Math.abs(at(4) - 0) < 1e-6 && Math.abs(at(12) - 0.35) < 1e-6,
        'far from the joint the picture is exactly on the collision top'
    );
    assert.ok(Math.abs(at(8) - 0.175) < 0.02, 'the joint is half way');
    for (let i = 1; i < points.length; i++) {
        const current = required(points[i], 'points[i]');
        const previous = required(points[i - 1], 'points[i - 1]');
        assert.ok(
            Math.abs(current.y - previous.y) < 0.2 || current.s > 0 || previous.s > 0,
            'no vertical cliff inside a smoothed step'
        );
    }
    assert.ok(STEP_SMOOTH >= 0.35);
});

void test('run ends are rounded and flagged as hill flanks; tall steps keep a (rounded) wall', () => {
    const points = runContour([ground('a', 0, 8, 0), ground('b', 8, 8, 2)]);
    const first = required(points[0], 'points[0]');
    const last = required(points.at(-1), 'points.at(-1)');
    assert.equal(first.s, 1);
    assert.equal(last.s, 1);
    assert.ok(first.y < 0 && last.y < 2);
    assert.ok(points.some((p) => Math.abs(p.x - 8) < 0.2 && p.y > 0.5 && p.y < 2));
});

void test('a sloped platform draws a straight line between its edges, joined smoothly to the flat ground', () => {
    const slope: TestPlatform = { ...ground('s', 8, 10, 0), rise: 4 };
    const run = [ground('a', 0, 8, 0), slope, ground('b', 18, 8, 4)];
    const points = runContour(run);
    const at = (x: number) => {
        for (let i = 1; i < points.length; i++) {
            const n = required(points[i], 'points[i]');
            if (n.x >= x) {
                const p = required(points[i - 1], 'points[i - 1]');
                return p.y + (n.y - p.y) * ((x - p.x) / (n.x - p.x || 1));
            }
        }
        return NaN;
    };
    assert.ok(Math.abs(at(13) - 2) < 0.15, `halfway up the slope (${at(13)})`);
    assert.ok(Math.abs(at(16) - 3.2) < 0.15);
    assert.ok(Math.abs(at(4) - 0) < 0.05 && Math.abs(at(22) - 4) < 0.05, 'flat ground either side');
    for (let i = 1; i < points.length; i++) assert.ok(required(points[i], 'p').x >= required(points[i - 1], 'p').x);
});

void test('a run that starts or ends on a slope keeps its rounded ends on the slope line', () => {
    const run = [{ ...ground('s', 0, 12, 0), rise: 3 }];
    const points = runContour(run);
    const last = required(points.at(-1), 'last');
    assert.ok(last.y > 2.0, `the right end hangs from the high edge (${last.y})`);
    const first = required(points[0], 'first');
    assert.ok(first.y < 0.2);
});

import { SKIN_PALETTES } from '../../Scripts/echo/game/TerrainSkin.ts';

void test('every world has a complete skin palette with valid colours', () => {
    for (const theme of ['jardins', 'marees', 'orage']) {
        const palette = required(SKIN_PALETTES[theme], theme);
        assert.equal(palette.lip.length, 4);
        assert.ok(palette.grass.length >= 3 && palette.flowers.length >= 3);
        const depths = palette.earth.map(([d]) => d);
        assert.deepEqual(
            depths,
            [...depths].sort((a, b) => a - b),
            'earth rows go down'
        );
        for (const hex of [...palette.lip, ...palette.grass, ...palette.flowers, ...palette.earth.map(([, c]) => c)])
            assert.match(hex, /^#[0-9a-f]{6}$/i);
    }
    assert.notDeepEqual(
        SKIN_PALETTES['marees']?.earth,
        SKIN_PALETTES['jardins']?.earth,
        'worlds do not share a palette'
    );
});
