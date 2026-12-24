import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createResources } from '../../Scripts/immersive/resources.ts';

void test('releasing resources removes listeners and clears timers exactly once', () => {
    const calls: [string, number][] = [];
    const host = {
        setTimeout: (_callback: () => void, delay: number) => {
            calls.push(['setTimeout', delay]);
            return 7;
        },
        setInterval: (_callback: () => void, delay: number) => {
            calls.push(['setInterval', delay]);
            return 8;
        },
        clearTimeout: (id: number) => calls.push(['clearTimeout', id]),
        clearInterval: (id: number) => calls.push(['clearInterval', id]),
    };
    const listeners: [string, string, unknown][] = [];
    const target = {
        addEventListener: (type: string, handler: unknown) => listeners.push(['add', type, handler]),
        removeEventListener: (type: string, handler: unknown) => listeners.push(['remove', type, handler]),
    } as unknown as EventTarget;
    const resources = createResources(host as unknown as Window & typeof globalThis);
    const handler = () => {};
    resources.listen(target, 'resize', handler);
    resources.timeout(() => {}, 520);
    resources.interval(() => {}, 40);
    resources.release();
    resources.release();

    assert.deepEqual(listeners, [
        ['add', 'resize', handler],
        ['remove', 'resize', handler],
    ]);
    for (const id of [7, 8]) {
        assert.equal(calls.filter(([name, value]) => name === 'clearTimeout' && value === id).length, 1);
        assert.equal(calls.filter(([name, value]) => name === 'clearInterval' && value === id).length, 1);
    }
});

void test('a timer cleared by its owner is not cleared again on release', () => {
    const cleared: number[] = [];
    const host = {
        setTimeout: () => 3,
        setInterval: () => 4,
        clearTimeout: (id: number) => cleared.push(id),
        clearInterval: () => {},
    };
    const resources = createResources(host as unknown as Window & typeof globalThis);
    const id = resources.interval(() => {}, 25);
    resources.clearTimer(id);
    resources.release();
    assert.deepEqual(cleared, [4]);
});
