import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorkshopState } from '../../Scripts/draw/workshop.ts';

// The sheet needs very little of the browser: events, a size, and the frames.
const stored = new Map<string, string>();
let fontSize = '16px';
Object.assign(globalThis, {
    document: { documentElement: {} },
    getComputedStyle: () => ({ fontSize }),
    localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
    },
    ResizeObserver: class {
        observe() {}
        disconnect() {}
    },
    WheelEvent: { DOM_DELTA_LINE: 1 },
    requestAnimationFrame: (draw: () => void) => {
        queueMicrotask(draw);
        return 1;
    },
    cancelAnimationFrame: () => {},
});
const { Workshop } = await import('../../Scripts/draw/workshop.ts');

class Sheet extends EventTarget {
    innerHTML = '';
    dataset: Record<string, string> = {};
    getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
    /** Pixels per millimetre, from the last viewBox. */
    scale = 0;
    setAttribute(_: string, viewBox: string) {
        this.scale = 800 / Number(viewBox.split(' ')[2]);
    }
    setPointerCapture() {}
    replaceChildren() {
        this.innerHTML = '';
    }
}

/** An empty sheet: 2 pixels per millimetre, the origin at 400, 300. */
function open(content: object | null = { points: [], closed: false }) {
    stored.clear();
    if (content) stored.set('jl-draw', JSON.stringify(content));
    const sheet = new Sheet();
    let state = {} as WorkshopState;
    const workshop = new Workshop(sheet as unknown as SVGSVGElement, (next) => (state = next));
    const send = (type: string, x: number, y: number, more: object = {}) =>
        sheet.dispatchEvent(
            Object.assign(new Event(type, { cancelable: true }), {
                clientX: x,
                clientY: y,
                pointerId: 1,
                button: 0,
                ...more,
            })
        );
    const drag = (from: [number, number], to: [number, number], more: object = {}) => {
        send('pointerdown', ...from, more);
        send('pointermove', ...to, more);
        send('pointerup', ...to, more);
    };
    const click = (x: number, y: number, more: object = {}) => drag([x, y], [x, y], more);
    const key = (name: string, more: object = {}) => {
        const event = Object.assign(new Event('keydown', { cancelable: true }), { key: name, ...more });
        sheet.dispatchEvent(event);
        return event.defaultPrevented;
    };
    const points = () => workshop.sketch.points.map(({ x, y }) => [x, y]);
    return { sheet, workshop, send, drag, click, key, points, state: () => state };
}

void test('clicks place points and a click on the first one closes the part', () => {
    const { click, points, state } = open();
    click(400, 300);
    click(601, 302);
    click(600, 500);
    assert.deepEqual(points(), [[0, 0], [100, 0], [100, 100]]); // prettier-ignore
    assert.equal(state().canClose, true);
    click(403, 297);
    assert.deepEqual([state().closed, state().area, state().points], [true, 5000, 3]);
    click(700, 100);
    assert.equal(points().length, 3, 'a closed part takes no more point');
});

void test('dragging a point is one step of the history; dragging the sheet moves the view only', () => {
    const { workshop, click, drag, send, points, state } = open();
    click(400, 300);
    click(600, 300);
    send('pointerdown', 600, 300);
    send('pointermove', 560, 340);
    send('pointermove', 400, 500);
    send('pointerup', 400, 500);
    assert.deepEqual(points(), [[0, 0], [0, 100]]); // prettier-ignore
    assert.equal(state().selected, 'B');
    workshop.undo();
    assert.deepEqual(points(), [[0, 0], [100, 0]]); // prettier-ignore
    drag([200, 100], [300, 100]);
    assert.equal(points().length, 2);
    click(500, 300);
    assert.deepEqual(points()[2], undefined, 'the first point is now under 500, 300');
    click(500, 500);
    assert.deepEqual(points()[2], [0, 100]);
});

void test('a second finger zooms and never draws', () => {
    const { send, points, workshop, click } = open();
    const second = { pointerId: 2 };
    send('pointerdown', 300, 300);
    send('pointerdown', 500, 300, second);
    send('pointermove', 600, 300, second);
    send('pointerup', 600, 300, second);
    send('pointerup', 300, 300);
    assert.deepEqual(points(), []);
    workshop.setOptions(0, true);
    click(300, 300);
    assert.deepEqual(points(), [[-50, 0]], 'the finger that did not move kept its place');
});

void test('a cancelled gesture leaves the part as it was', () => {
    const { send, click, points } = open();
    click(400, 300);
    click(600, 300);
    send('pointerdown', 600, 300);
    send('pointermove', 600, 500);
    send('pointercancel', 600, 500);
    assert.deepEqual(points(), [[0, 0], [100, 0]]); // prettier-ignore
});

void test('a part can be drawn and corrected from the keyboard alone', () => {
    const { key, points, state } = open();
    key('Enter');
    for (const [arrow, times] of [
        ['ArrowRight', 2],
        ['ArrowDown', 1],
    ] as const) {
        for (let index = 0; index < times; index += 1) key(arrow, { shiftKey: true });
        key(' ');
    }
    assert.deepEqual(points(), [[0, 0], [100, 0], [100, 50]]); // prettier-ignore
    key('PageDown');
    key('PageUp');
    assert.equal(state().selected, 'C');
    key('ArrowDown');
    assert.deepEqual([points()[2], state().selected], [[100, 55], 'C']);
    key('Delete');
    assert.equal(points().length, 2);
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true, shiftKey: true });
    assert.equal(points().length, 2);
    assert.deepEqual([key('Tab'), key('c', { ctrlKey: true })], [false, false], 'the browser keeps its keys');
});

void test('exact values, deletion and options are sent to the page', () => {
    const { workshop, state } = open({ points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 30 }], closed: false }); // prettier-ignore
    workshop.setLength(0, 82.5);
    workshop.setAngle(1, 120);
    assert.deepEqual(state().sides.map((side) => [side.name, side.length]), [['AB', 82.5], ['BC', 30]]); // prettier-ignore
    assert.deepEqual(state().corners, [{ index: 1, name: 'B', degrees: 120, editable: true }]);
    workshop.setOptions(10, false);
    workshop.setOptions(3, false);
    assert.deepEqual([state().step, state().keepShape], [10, false]);
    workshop.deletePoint();
    assert.equal(state().points, 2);
    workshop.clear();
    assert.deepEqual([state().points, state().canUndo], [0, true]);
});

void test('the part is found again at the next visit, and a first visit shows the example', () => {
    const first = open(null);
    assert.equal(first.state().points, 7);
    first.workshop.setOptions(1, false);
    first.workshop.deletePoint();
    const saved = JSON.parse(stored.get('jl-draw') ?? '{}') as object;
    const next = open(saved);
    assert.deepEqual([next.state().points, next.state().step, next.state().keepShape], [6, 1, false]);
});

void test('the dimensions grow with the text of the page', async () => {
    const sizes = async (text: string) => {
        fontSize = text;
        const { sheet, workshop } = open(null);
        workshop.zoom(1);
        await Promise.resolve();
        return { size: Number(/font-size="([\d.]+)"/.exec(sheet.innerHTML)?.[1]), scale: Number(sheet.scale) };
    };
    const normal = await sizes('16px');
    const large = await sizes('24px');
    fontSize = '16px';
    const onScreen = ({ size, scale }: { size: number; scale: number }) => size * scale;
    assert.ok(Math.abs(onScreen(large) / onScreen(normal) - 1.5) < 0.02, 'half as large again');
});

void test('nothing answers once the page is left', async () => {
    const { workshop, sheet, click, points } = open();
    await Promise.resolve();
    assert.match(sheet.innerHTML, /<path/);
    workshop.dispose();
    click(400, 300);
    assert.deepEqual([points(), sheet.innerHTML], [[], '']);
});
