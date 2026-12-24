import assert from 'node:assert/strict';
import test from 'node:test';
import { fitView, formatNumber, gridMarkup, sketchFile, sketchMarkup, zoomView } from '../../Scripts/draw/markup.ts';
import { EMPTY, EXAMPLE } from '../../Scripts/draw/model.ts';
import { History } from '../../Scripts/draw/history.ts';

void test('the drawing carries its dimensions, its angles and the names of its points', () => {
    const markup = sketchMarkup(EXAMPLE, 0.5);
    for (const text of ['>180<', '>50<', '>86<', '>80<', '>144,5°<', '>A<', '>G<'])
        assert.ok(markup.includes(text), text);
    assert.doesNotMatch(markup, /NaN|undefined|Infinity/);
    assert.equal(formatNumber(12.34), '12,3');
});

void test('a name is never written on an extension line, however open the angle', () => {
    for (let turn = 2; turn <= 120; turn += 2) {
        const angle = (turn * Math.PI) / 180;
        const corner = { x: 100 + 100 * Math.cos(angle), y: 100 * Math.sin(angle) };
        const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, corner, { x: 0, y: 200 }];
        const markup = sketchMarkup({ points, closed: true }, 0.25);
        const names = [...markup.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*>[A-D]</g)];
        // The first two lines of a dimension are its extension lines.
        const lines = [...markup.matchAll(/<path d="((?:M[-\d.]+ [-\d.]+L[-\d.]+ [-\d.]+){2})/g)].flatMap(([, path]) =>
            [...(path ?? '').matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)].map((line) =>
                line.slice(1).map(Number)
            )
        );
        assert.deepEqual([names.length, lines.length], [4, 8]);
        for (const [, x, y] of names)
            for (const [ax = 0, ay = 0, bx = 0, by = 0] of lines) {
                const [dx, dy, px, py] = [bx - ax, by - ay, Number(x) - ax, Number(y) - ay];
                const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy)));
                const gap = Math.hypot(px - t * dx, py - t * dy) / 0.25;
                assert.ok(gap > 6.5, `${gap.toFixed(1)} px at ${turn}°`);
            }
    }
});

/** The rectangle of each text, as a function that tells whether a place is inside it. */
function textBoxes(markup: string) {
    const texts = /<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)"[^>]*?(?:rotate\(([-\d.]+)[^>]*)?>([^<]+)</g;
    return Array.from(markup.matchAll(texts), ([, x, y, fontSize, degrees = 0, content = '']) => {
        const size = Number(fontSize);
        // A digit is 0.56 em wide and 0.72 em high in Arial, as in most fonts without serifs.
        const [width, height] = [content.length * 0.56 * size, 0.72 * size];
        const turn = (Number(degrees) * Math.PI) / 180;
        const place = (along: number, across: number) => ({
            x: Number(x) + Math.cos(turn) * along * width - Math.sin(turn) * across * height,
            y: Number(y) + Math.sin(turn) * along * width + Math.cos(turn) * across * height,
        });
        const holds = (at: { x: number; y: number }) => {
            const [dx, dy] = [at.x - Number(x), at.y - Number(y)];
            const along = dx * Math.cos(turn) + dy * Math.sin(turn);
            const across = dy * Math.cos(turn) - dx * Math.sin(turn);
            return Math.abs(along) < width / 2 && Math.abs(across) < height / 2;
        };
        return { content, place, holds };
    });
}

function coveredTexts(markup: string) {
    const parts = Array.from({ length: 21 }, (_, index) => index / 20 - 0.5);
    const boxes = textBoxes(markup);
    return boxes.flatMap((a, index) =>
        boxes
            .slice(index + 1)
            .filter((b) => parts.some((along) => parts.some((across) => b.holds(a.place(along, across)))))
            .map((b) => `${a.content} and ${b.content}`)
    );
}

void test('no value hides another one, from the smallest phone to the largest screen', () => {
    for (let width = 270; width <= 2400; width += 15) {
        const { scale } = fitView(EXAMPLE, width, Math.max(320, width * 0.6));
        const markup = sketchMarkup(EXAMPLE, 1 / scale);
        assert.equal(textBoxes(markup).length, 16, 'seven names, seven lengths and two angles');
        assert.deepEqual(coveredTexts(markup), [], `sheet of ${width} px`);
    }
});

void test('a value stays in the middle of its line when nothing is in its way', () => {
    const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }]; // prettier-ignore
    const markup = sketchMarkup({ points, closed: true }, 0.25);
    const places = Array.from(markup.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*>(?:100|80)</g), ([, x, y]) => [x, y].map(Number)); // prettier-ignore
    assert.deepEqual(places, [[106.25, 40], [-6.25, 40], [50, -6.25], [50, 86.25]]); // prettier-ignore
});

void test('nothing is drawn on an empty sheet but the next point', () => {
    assert.doesNotMatch(sketchMarkup(EMPTY, 1), /<path|<circle/);
    assert.match(sketchMarkup(EMPTY, 1, { draft: { x: 10, y: 5 } }), /<path/);
    const line = { points: [{ x: 0, y: 0 }], closed: false };
    assert.match(sketchMarkup(line, 1, { draft: { x: 30, y: 40 } }), />50 mm</);
});

void test('the exported file has its real size and stands alone', () => {
    const { markup, ratio } = sketchFile(EXAMPLE);
    const [, width, height] = /width="([\d.]+)mm" height="([\d.]+)mm"/.exec(markup) ?? [];
    const [, w, h] = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(markup) ?? [];
    assert.deepEqual([width, height], [w, h], 'one unit is one millimetre');
    assert.ok(Number(width) > 180 && Math.abs(ratio - Number(width) / Number(height)) < 0.001);
    assert.match(markup, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg".*<\/svg>$/);
});

void test('the grid stays light at every zoom', () => {
    for (const scale of [0.05, 0.3, 1, 7, 60]) {
        const [width, height] = [1200 / scale, 700 / scale];
        const count = gridMarkup({ left: -width / 2, top: -height / 2, width, height }, 1 / scale).split('M').length;
        assert.ok(count > 4 && count < 400, `${count} lines at ${scale}`);
    }
});

void test('the zoom keeps the point under the pointer and stays within its limits', () => {
    const view = { x: 0, y: 0, scale: 2 };
    const zoomed = zoomView(view, 2, { x: 50, y: 10 });
    assert.deepEqual(zoomed, { x: 25, y: 5, scale: 4 });
    assert.equal(zoomView(view, 1e6, view).scale, 60);
    assert.equal(zoomView(view, 1e-6, view).scale, 0.05);
    const fitted = fitView(EXAMPLE, 800, 600);
    assert.deepEqual([fitted.x, fitted.y], [0, 0]);
    assert.ok(180 * fitted.scale <= 800 && 120 * fitted.scale <= 600);
    // On a very large screen, the part still fills the sheet.
    assert.ok(120 * fitView(EXAMPLE, 3000, 1400).scale > 1200);
    assert.equal(fitView(EMPTY, 800, 600).scale, 2);
});

void test('undo and redo; a new change forgets what was undone', () => {
    const history = new History();
    const one = { points: [{ x: 0, y: 0 }], closed: false };
    assert.equal(history.undo() || history.redo() || history.commit(EMPTY), false);
    assert.ok(history.commit(one) && history.undo());
    assert.deepEqual([history.current, history.canRedo], [EMPTY, true]);
    assert.ok(history.redo() && history.undo() && history.commit(EXAMPLE));
    assert.deepEqual([history.current, history.canRedo, history.canUndo], [EXAMPLE, false, true]);
});
