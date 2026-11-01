import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

// Exercise the real layout wait without WebGL or the CDN. Only the reusable
// vectors are constructed when the drawing module is imported.
const dataUrl = (source: string) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const three = dataUrl('export class Vector2 {} export class Vector3 {}');
const gpuLoss = dataUrl('export function watchGpuLoss() {}');
const webgpu = dataUrl('export class WebGPURenderer {}');
const source = stripTypeScriptTypes(
    (await readFile(new URL('../../Scripts/entries/draw.ts', import.meta.url), 'utf8'))
        .replace(/^\uFEFF/, '')
        .replace(/^import \* as THREE from [^;]+;/m, `import * as THREE from '${three}';`)
        .replace(/^import \{ watchGpuLoss \} from [^;]+;/m, `import { watchGpuLoss } from '${gpuLoss}';`)
        .replace(/^import \{ WebGPURenderer \} from [^;]+;/m, `import { WebGPURenderer } from '${webgpu}';`)
);
const { waitForLayout, panDelta } = await import(dataUrl(`${source}\nexport { waitForLayout };`));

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

void test('drawing waits for two visible frames and clears its fallback timer', async (context) => {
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

void test('a hidden tab finishes without a frame and leaves no queued callbacks', async (context) => {
    const { frames, timers, tick } = mockFrames(context);
    const waiting = waitForLayout();
    tick(timers);
    await waiting;
    assert.equal(frames.size, 0);
    assert.equal(timers.size, 0);
});

void test('suspending between the first and second frame also finishes cleanly', async (context) => {
    const { frames, timers, tick } = mockFrames(context);
    const waiting = waitForLayout();
    tick(frames);
    tick(timers);
    await waiting;
    assert.equal(frames.size, 0);
    assert.equal(timers.size, 0);
});

void test('dragging the background moves the camera against the cursor, scaled by the zoom', () => {
    // 1000 px wide canvas showing 200 world units: 1 px = 0.2 u (the drawing follows the cursor).
    assert.deepEqual(panDelta(50, 0, 200, 100, 1000, 500), { x: -10, y: 0 });
    // Screen y grows downwards, world y upwards.
    assert.deepEqual(panDelta(0, 50, 200, 100, 1000, 500), { x: -0, y: 10 });
    assert.deepEqual(panDelta(-25, -25, 400, 400, 1000, 1000), { x: 10, y: -10 });
    // A canvas without a size never produces NaN.
    assert.deepEqual(panDelta(10, 10, 200, 100, 0, 0), { x: 0, y: 0 });
});
