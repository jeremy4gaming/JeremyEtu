import assert from 'node:assert/strict';
import test from 'node:test';

const page = { hidden: false };
Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), {
        matchMedia: () => ({ matches: false }),
        devicePixelRatio: 2,
    }),
    document: page,
});
const { state } = await import('../../Scripts/immersive/runtime/context.ts');
const { adaptPicture, fitPicture } = await import('../../Scripts/immersive/runtime/view.ts');

let time = 1;
/** Draws at this pace, on a renderer that only notes what it is asked for. */
function draw(imagesPerSecond: number, seconds: number) {
    for (const end = time + seconds * 1000; time < end; time += 1000 / imagesPerSecond) adaptPicture(time);
}
const drawn = { pixelRatio: 0, shadowMap: { enabled: true } };
state.view.container = { clientWidth: 1440, clientHeight: 900 } as HTMLElement;
state.view.renderer = {
    shadowMap: drawn.shadowMap,
    setPixelRatio: (ratio: number) => (drawn.pixelRatio = ratio),
} as unknown as typeof state.view.renderer;

void test('the setting gives the finest picture', () => {
    for (const [quality, ratio, shadows] of [
        ['high', 2, true],
        ['performance', 1, false],
        ['balanced', 1.5, true],
    ] as const) {
        state.settings.quality = quality;
        fitPicture();
        assert.deepEqual(drawn, { pixelRatio: ratio, shadowMap: { enabled: shadows } });
    }
});

void test('a page that nobody looks at says nothing of the machine', () => {
    page.hidden = true;
    draw(1, 60);
    page.hidden = false;
    draw(60, 10);
    assert.equal(drawn.pixelRatio, 1.5);
});

void test('a machine that cannot keep up gets fewer pixels, then no shadows', () => {
    state.race.phase = 'running';
    draw(25, 5);
    assert.ok(drawn.pixelRatio < 1.5);
    assert.equal(drawn.shadowMap.enabled, true);
    draw(5, 20);
    assert.deepEqual(drawn, { pixelRatio: 0.5, shadowMap: { enabled: false } });
});

void test('a denser display does not ask more of it', () => {
    window.devicePixelRatio = 1;
    draw(60, 1);
    assert.equal(drawn.pixelRatio, 0.5);
    assert.equal(state.view.rendering.maximum, 1);
});
