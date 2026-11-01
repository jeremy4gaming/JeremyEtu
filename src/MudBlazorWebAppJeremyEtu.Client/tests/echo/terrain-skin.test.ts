import test from 'node:test';
import assert from 'node:assert/strict';
import { groundRuns, runContour, STEP_SMOOTH } from '../../Scripts/echo/game/TerrainSkin.ts';
import type { SkinPlatform } from '../../Scripts/echo/game/TerrainSkin.ts';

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
    for (let index = 1; index < points.length; index++)
        assert.ok(points[index].x >= points[index - 1].x, 'monotonic x');
    const at = (x: number) => {
        for (let i = 1; i < points.length; i++)
            if (points[i].x >= x) {
                const p = points[i - 1];
                const n = points[i];
                return p.y + (n.y - p.y) * ((x - p.x) / (n.x - p.x || 1));
            }
        return NaN;
    };
    assert.ok(
        Math.abs(at(4) - 0) < 1e-6 && Math.abs(at(12) - 0.35) < 1e-6,
        'far from the joint the picture is exactly on the collision top'
    );
    assert.ok(Math.abs(at(8) - 0.175) < 0.02, 'the joint is half way');
    for (let i = 1; i < points.length; i++)
        assert.ok(
            Math.abs(points[i].y - points[i - 1].y) < 0.2 || points[i].s > 0 || points[i - 1].s > 0,
            'no vertical cliff inside a smoothed step'
        );
    assert.ok(STEP_SMOOTH >= 0.35);
});

void test('run ends are rounded and flagged as hill flanks; tall steps keep a (rounded) wall', () => {
    const points = runContour([ground('a', 0, 8, 0), ground('b', 8, 8, 2)]);
    assert.equal(points[0].s, 1);
    assert.equal(points[points.length - 1].s, 1);
    assert.ok(points[0].y < 0 && points[points.length - 1].y < 2);
    assert.ok(points.some((p) => Math.abs(p.x - 8) < 0.2 && p.y > 0.5 && p.y < 2));
});
