import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

// Exercise the real layout wait without WebGL or the CDN. Only the reusable
// vectors are constructed when the drawing module is imported.
const dataUrl = (source: string) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const three = dataUrl('export class Vector2 {} export class Vector3 {}');
const source = stripTypeScriptTypes((await readFile(new URL('../../Scripts/entries/draw.ts', import.meta.url), 'utf8'))
    .replace(/^\uFEFF/, '')
    .replace(/^import \* as THREE from [^;]+;/m, `import * as THREE from '${three}';`));
const { waitForLayout } = await import(dataUrl(`${source}\nexport { waitForLayout };`));

function mockFrames(context: TestContext) {
    let nextId = 1;
    const frames = new Map<number, () => void>();
    const timers = new Map<number, () => void>();
    context.mock.method(globalThis, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
        const id = nextId++;
        frames.set(id, callback as () => void);
        return id;
    });
    context.mock.method(globalThis, 'cancelAnimationFrame', (id: number) => frames.delete(id));
    context.mock.method(globalThis, 'setTimeout', ((callback: () => void) => {
        const id = nextId++;
        timers.set(id, callback);
        return id;
    }) as unknown as typeof setTimeout);
    context.mock.method(globalThis, 'clearTimeout', (id: number) => timers.delete(id));
    const tick = (callbacks: Map<number, () => void>) => {
        const [id, callback] = callbacks.entries().next().value!;
        callbacks.delete(id);
        callback();
    };
    return { frames, timers, tick };
}

// Node does not normally define animation frame APIs; these stubs exist only
// in this test process and let mock.method provide deterministic frame queues.
globalThis.requestAnimationFrame ??= () => 0;
globalThis.cancelAnimationFrame ??= () => {};

test('drawing waits for two visible frames and clears its fallback timer', async context => {
    const { frames, timers, tick } = mockFrames(context);
    const waiting = waitForLayout();
    assert.equal(frames.size, 1);
    tick(frames);
    assert.equal(frames.size, 1);
    tick(frames);
    await waiting;
    assert.equal(frames.size, 0);
    assert.equal(timers.size, 0);
});

test('a hidden tab finishes without a frame and leaves no queued callbacks', async context => {
    const { frames, timers, tick } = mockFrames(context);
    const waiting = waitForLayout();
    tick(timers);
    await waiting;
    assert.equal(frames.size, 0);
    assert.equal(timers.size, 0);
});

test('suspending between the first and second frame also finishes cleanly', async context => {
    const { frames, timers, tick } = mockFrames(context);
    const waiting = waitForLayout();
    tick(frames);
    tick(timers);
    await waiting;
    assert.equal(frames.size, 0);
    assert.equal(timers.size, 0);
});
