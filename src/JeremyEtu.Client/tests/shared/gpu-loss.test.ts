import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { watchGpuLoss } from '../../Scripts/shared/gpu-loss.ts';

// The real renderer and its real WebGPU backend run here; only the graphics device and the page are fakes.

class FakeElement {
    className = '';
    textContent = '';
    type = '';
    isConnected = true;
    style = { cssText: '' };
    children: FakeElement[] = [];
    setAttribute() {}
    addEventListener() {}
    append(...nodes: FakeElement[]) {
        this.children.push(...nodes);
    }
    appendChild(node: FakeElement) {
        this.children.push(node);
        return node;
    }
    querySelector(selector: string) {
        return this.children.find((child) => `.${child.className}` === selector) ?? null;
    }
}

function fakeDevice() {
    const { promise, resolve } = Promise.withResolvers<{ reason: string; message: string }>();
    return { device: { features: new Set(['core-features-and-limits']), limits: {}, lost: promise }, lose: resolve };
}

function fakeGlobal(context: TestContext, name: 'document' | 'self', value: unknown) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    context.after(() => {
        if (previous) Object.defineProperty(globalThis, name, previous);
        else Reflect.deleteProperty(globalThis, name);
    });
}

function setUp(context: TestContext) {
    context.mock.method(console, 'error', () => {});
    fakeGlobal(context, 'document', { createElement: () => new FakeElement() });
    fakeGlobal(context, 'self', { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });

    const { device, lose } = fakeDevice();
    const canvas = { style: {}, width: 1, height: 1, addEventListener() {}, removeEventListener() {} };
    const renderer = new THREE.WebGPURenderer({
        canvas: canvas as unknown as HTMLCanvasElement,
        device: device as unknown as GPUDevice,
    });
    const host = new FakeElement();
    return { renderer, host, lose, watch: () => watchGpuLoss(renderer, host as unknown as HTMLElement) };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

void test('a device lost after init shows the reload notice once and stops the loop', async (context) => {
    const { renderer, host, lose, watch } = setUp(context);
    watch();
    await renderer.init();
    await renderer.setAnimationLoop(() => {});
    assert.notEqual(renderer.getAnimationLoop(), null);
    assert.equal(host.children.length, 0);

    lose({ reason: 'unknown', message: 'driver reset' });
    await settle();
    assert.equal(host.children.length, 1);
    assert.equal(host.children[0]?.className, 'gpu-lost');
    assert.equal(renderer.getAnimationLoop(), null);

    renderer.onDeviceLost({ api: 'WebGPU', message: 'again', reason: null, originalEvent: null });
    assert.equal(host.children.length, 1);
});

void test('a device destroyed on purpose stays silent', async (context) => {
    const { renderer, host, lose, watch } = setUp(context);
    watch();
    await renderer.init();
    lose({ reason: 'destroyed', message: '' });
    await settle();
    assert.equal(host.children.length, 0);
});

void test('a page already left shows nothing', async (context) => {
    const { renderer, host, lose, watch } = setUp(context);
    watch();
    await renderer.init();
    host.isConnected = false;
    lose({ reason: 'unknown', message: '' });
    await settle();
    assert.equal(host.children.length, 0);
});
