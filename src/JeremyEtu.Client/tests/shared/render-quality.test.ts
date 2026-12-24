import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    createRenderQuality,
    fitRatio,
    maximumPixelRatio,
    measureRenderQuality,
    restartMeasurement,
} from '../../Scripts/shared/render-quality.ts';

/** What an image costs, in ms: as much whatever its size, plus so much per million pixels. Its display never waits. */
interface Machine {
    fixed: number;
    megapixel: number;
    hertz?: number;
    density?: number;
}
const WIDTH = 1440,
    HEIGHT = 900;

/** Plays on a machine that exists only here, and notes each change of the picture. */
function play(machine: Machine, seconds: number, { riding = true, quality = createRenderQuality() } = {}) {
    const { fixed, megapixel, hertz = 60, density = 1 } = machine;
    fitRatio(quality, maximumPixelRatio(WIDTH, HEIGHT, density, 2));
    const changes: { at: number; ratio: number }[] = [];
    let time = 0;
    while (time < seconds) {
        const pixels = (WIDTH * HEIGHT * quality.pixelRatio ** 2) / 1e6;
        // Without their finish, the pixels take half of the time.
        const cost = (fixed + pixels * megapixel * (quality.strain === 'overwhelmed' ? 0.5 : 1)) / 1000;
        // An image that misses its turn waits for the next one.
        const interval = Math.max(1, Math.ceil(cost * hertz - 1e-6)) / hertz;
        time += interval;
        const { pixelRatio } = quality;
        measureRenderQuality(quality, interval, riding);
        if (quality.pixelRatio !== pixelRatio) changes.push({ at: time, ratio: quality.pixelRatio });
    }
    return { quality, changes };
}

void test('a machine that keeps up draws at the density of its display, from the first image to the last', () => {
    for (const machine of [
        { fixed: 4, megapixel: 1 },
        { fixed: 3, megapixel: 1, hertz: 120 },
        { fixed: 5, megapixel: 2, density: 2 },
        // Displays slower than most, which the machine follows.
        { fixed: 4, megapixel: 1, hertz: 48 },
        { fixed: 4, megapixel: 1, hertz: 40 },
    ]) {
        const { quality, changes } = play(machine, 120);
        assert.deepEqual(changes, [], JSON.stringify(machine));
        assert.equal(quality.pixelRatio, machine.density ?? 1);
        assert.equal(quality.strain, 'none');
    }
});

void test('a slow graphics card is smooth within a few seconds, then the picture no longer changes', () => {
    for (const machine of [
        { fixed: 4, megapixel: 12 },
        { fixed: 4, megapixel: 6, density: 2 },
        { fixed: 4, megapixel: 4, density: 2 },
    ]) {
        const { quality, changes } = play(machine, 300);
        const label = `${JSON.stringify(machine)}: ${JSON.stringify(changes)}`;
        assert.ok(changes[0]!.at < 6, label);
        assert.equal(quality.fps, 60, label);
        assert.equal(quality.strain, 'none', label);
        assert.ok(quality.pixelRatio >= 0.8 && quality.pixelRatio < (machine.density ?? 1), label);
        assert.ok(changes.at(-1)!.at < 60, label);
    }
});

void test('a display seen at 120 images per second is worth a few pixels', () => {
    const { quality } = play({ fixed: 3, megapixel: 1, hertz: 120 }, 10);
    assert.equal(quality.refreshRate, 120);
    play({ fixed: 2, megapixel: 7, hertz: 120 }, 60, { quality });
    assert.equal(quality.fps, 120);
    assert.ok(quality.pixelRatio >= 0.8 && quality.pixelRatio < 1);
});

void test('when fewer pixels change nothing, the picture gets them back', () => {
    const batterySaver: Machine = { fixed: 4, megapixel: 1, hertz: 30, density: 2 };
    const busyProcessor: Machine = { fixed: 40, megapixel: 1 };
    for (const machine of [batterySaver, busyProcessor]) {
        const { quality, changes } = play(machine, 300);
        assert.equal(quality.pixelRatio, machine.density ?? 1);
        assert.ok(changes.at(-1)!.at < 20, `${JSON.stringify(changes)}`);
        assert.equal(quality.strain, 'slow', 'fewer effects, but with their finish');
    }
});

void test('when fewer pixels are not enough, the finish goes: the picture moves at last', () => {
    const { quality, changes } = play({ fixed: 6, megapixel: 45 }, 300);
    assert.equal(quality.strain, 'overwhelmed');
    assert.equal(quality.fps, 60);
    assert.ok(quality.pixelRatio >= 0.5 && quality.pixelRatio < 0.8);
    assert.ok(changes.at(-1)!.at < 60, JSON.stringify(changes));
});

void test('without a graphics card, menus included, the lightest picture comes after a few images', () => {
    for (const riding of [true, false]) {
        const { quality, changes } = play({ fixed: 200, megapixel: 2300 }, 60, { riding });
        assert.equal(quality.strain, 'overwhelmed');
        assert.deepEqual(
            changes.map(({ ratio }) => ratio),
            [0.5]
        );
        assert.ok(changes[0]!.at < 13, `after ${changes[0]!.at} s, at three seconds per image`);
    }
});

void test('a density that is far too fine goes down at once, and the picture keeps its finish', () => {
    const { quality, changes } = play({ fixed: 1, megapixel: 17, density: 2 }, 60);
    assert.ok(changes[0]!.at < 6);
    assert.equal(quality.strain, 'none');
    assert.equal(quality.fps, 60);
});

void test('a menu waits for a run to judge the resolution', () => {
    assert.deepEqual(play({ fixed: 4, megapixel: 12 }, 60, { riding: false }).changes, []);
});

void test('a long image, alone, says nothing of the machine', () => {
    const quality = createRenderQuality();
    for (let second = 0; second < 120; second++) {
        for (let image = 0; image < 59; image++) assert.equal(measureRenderQuality(quality, 1 / 60, true), false);
        assert.equal(measureRenderQuality(quality, 2.4, true), false);
    }
    assert.equal(quality.fps, 60);
});

void test('a new run tries again the resolution that was too much', () => {
    const { quality } = play({ fixed: 4, megapixel: 12 }, 120);
    assert.ok(quality.pixelRatio < 1);
    const { changes } = play({ fixed: 4, megapixel: 4 }, 60, { quality });
    assert.deepEqual(changes, [], 'not in the same run');
    restartMeasurement(quality);
    play({ fixed: 4, megapixel: 4 }, 60, { quality });
    assert.equal(quality.pixelRatio, 1);
});

void test('the resolution follows the window and the display, but not further than the machine can', () => {
    const quality = createRenderQuality();
    fitRatio(quality, 2);
    assert.equal(quality.pixelRatio, 2, 'on a denser display');
    fitRatio(quality, 1.5);
    assert.equal(quality.pixelRatio, 1.5, 'in a larger window');
    quality.pixelRatio = 1.2;
    fitRatio(quality, 2);
    assert.equal(quality.pixelRatio, 1.2, 'chosen for the machine');
    fitRatio(quality, 1);
    assert.equal(quality.pixelRatio, 1);
});

void test('a 4K HiDPI monitor does not ask for an 8K picture', () => {
    assert.equal(maximumPixelRatio(1920, 1080, 2, 2), 2);
    assert.equal(maximumPixelRatio(3840, 2160, 2, 2), 1);
    assert.equal(maximumPixelRatio(1280, 720, 3, 1.5), 1.5);
    assert.equal(maximumPixelRatio(2560, 1440, 2, 2), 1.5);
});

void test('the game hears of each change, of the pixels or of the effects, and of nothing else', () => {
    const quality = createRenderQuality();
    let told = 0;
    for (let image = 0; image < 3000; image++) {
        const before = `${quality.pixelRatio} ${quality.strain}`;
        const changed = measureRenderQuality(quality, 1 / 20, true);
        assert.equal(changed, `${quality.pixelRatio} ${quality.strain}` !== before);
        told += Number(changed);
    }
    assert.ok(told > 0);
});
