import assert from 'node:assert/strict';
import test from 'node:test';
import {
    addPoint,
    alignTo,
    boundsOf,
    canClose,
    corners,
    EMPTY,
    EXAMPLE,
    MAX_POINTS,
    measure,
    movePoint,
    parseSketch,
    pointName,
    removePoint,
    setAngle,
    setClosed,
    setLength,
    sides,
    snap,
} from '../../Scripts/draw/model.ts';
import type { Sketch } from '../../Scripts/draw/model.ts';

const part = (points: [number, number][], closed = false): Sketch => ({
    points: points.map(([x, y]) => ({ x, y })),
    closed,
});
const flat = (sketch: Sketch) => sketch.points.map(({ x, y }) => [x, y]);
const lengths = (sketch: Sketch) => sides(sketch).map((side) => Math.round(side.length * 100) / 100);
const angles = (sketch: Sketch) => corners(sketch).map((corner) => Math.round(corner.degrees * 100) / 100);
const square = part([[0, 0], [100, 0], [100, 100], [0, 100]], true); // prettier-ignore
const stairs = part([[0, 0], [50, 0], [50, 30], [90, 30]]); // prettier-ignore

void test('points are snapped to the grid, or to the nearest multiple of 45 degrees', () => {
    assert.deepEqual(snap({ x: 12.4, y: -7.6 }, 5), { x: 10, y: -10 });
    assert.deepEqual(snap({ x: 12.4, y: -7.6 }, 0), { x: 12.4, y: -7.6 });
    assert.deepEqual(alignTo({ x: 0, y: 0 }, { x: 48, y: 4 }, 10), { x: 50, y: 0 });
    assert.deepEqual(alignTo({ x: 10, y: 10 }, { x: 11, y: -30 }, 0), { x: 10, y: -30.012 });
});

void test('a point is added once, up to the limit, and never to a closed part', () => {
    const one = addPoint(EMPTY, { x: 1, y: 2 });
    assert.deepEqual(flat(one), [[1, 2]]);
    assert.equal(addPoint(one, { x: 1, y: 2 }), one, 'the same place twice');
    assert.equal(addPoint(square, { x: 5, y: 5 }), square);
    const full = part(Array.from({ length: MAX_POINTS }, (_, index) => [index, 0]));
    assert.equal(addPoint(full, { x: 0, y: 50 }), full);
});

void test('a part closes from three points and reopens when too few remain', () => {
    assert.equal(canClose(part([[0, 0], [1, 0]])), false); // prettier-ignore
    const triangle = setClosed(part([[0, 0], [10, 0], [0, 10]]), true); // prettier-ignore
    assert.equal(triangle.closed, true);
    assert.equal(sides(triangle).length, 3);
    const opened = removePoint(triangle, 1);
    assert.deepEqual([opened.closed, flat(opened)], [false, [[0, 0], [0, 10]]]); // prettier-ignore
    assert.equal(removePoint(opened, 9), opened);
});

void test('sides, corners, perimeter and area of a part', () => {
    assert.deepEqual(measure(square), { length: 400, area: 10_000, clockwise: true });
    assert.deepEqual(angles(square), [90, 90, 90, 90]);
    assert.deepEqual(sides(square).map((side) => side.editable), [true, true, true, false]); // prettier-ignore
    assert.equal(measure(stairs).area, 0);
    assert.deepEqual(lengths(stairs), [50, 30, 40]);
    assert.deepEqual(boundsOf(stairs.points), { left: 0, top: 0, width: 90, height: 30 });
    assert.deepEqual([pointName(0), pointName(25), pointName(26)], ['A', 'Z', 'A1']);
});

void test('a length or an angle takes its exact value and the rest follows unchanged', () => {
    const longer = setLength(stairs, 0, 80);
    assert.deepEqual(flat(longer), [[0, 0], [80, 0], [80, 30], [120, 30]]); // prettier-ignore
    for (const degrees of [30, 90, 120, 180]) {
        const turned = setAngle(stairs, 1, degrees);
        assert.deepEqual(angles(turned), [degrees, 90]);
        assert.deepEqual(lengths(turned), [50, 30, 40]);
    }
    const other = setAngle(part([[0, 0], [50, 0], [50, -30]]), 1, 45); // prettier-ignore
    assert.ok((other.points[2]?.y ?? 0) < 0, 'the corner stays open on the same side');
});

void test('an impossible value changes nothing', () => {
    for (const length of [0, -5, Number.NaN, Infinity]) assert.equal(setLength(stairs, 0, length), stairs);
    for (const degrees of [0, 181, Number.NaN]) assert.equal(setAngle(stairs, 1, degrees), stairs);
    assert.equal(setLength(square, 3, 10), square, 'the closing side follows from the others');
    assert.equal(setAngle(stairs, 0, 10), stairs);
    assert.equal(setLength(stairs, 9, 10), stairs);
});

void test('moving a point brings the rest along, or moves alone', () => {
    const block = movePoint(stairs, 1, { x: 0, y: 50 }, true);
    assert.deepEqual(lengths(block), [50, 30, 40]);
    assert.deepEqual(angles(block), angles(stairs));
    assert.deepEqual(flat(movePoint(stairs, 1, { x: 60, y: 5 }, false)), [[0, 0], [60, 5], [50, 30], [90, 30]]); // prettier-ignore
    assert.deepEqual(
        flat(movePoint(square, 0, { x: -10, y: 0 }, true))[1],
        [100, 0],
        'a closed part keeps its other points'
    );
    assert.equal(movePoint(stairs, 1, { x: 0, y: 0 }, true), stairs, 'two points never share a place');
});

void test('a stored part is read back, and anything else is refused', () => {
    assert.deepEqual(parseSketch(JSON.stringify(EXAMPLE)), EXAMPLE);
    for (const json of [
        null,
        '',
        '{',
        'null',
        '{}',
        '{"points":3}',
        '{"points":[null]}',
        '{"points":[{"x":"<svg>","y":1}]}',
        '{"points":[{"x":1e9,"y":0}]}',
    ]) {
        assert.equal(parseSketch(json), null, String(json));
    }
    assert.equal(parseSketch('{"points":[{"x":0,"y":0}],"closed":true}')?.closed, false);
});
