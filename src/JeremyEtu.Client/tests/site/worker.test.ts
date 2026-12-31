import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { OFFLINE_PAGE, startWorker } from '../../Scripts/site/worker.ts';
import type { WorkerScope } from '../../Scripts/site/worker.ts';
import { required } from '../../Scripts/shared/required.ts';

const ORIGIN = 'https://jeremy-lab.test';
const LASTING = { 'Cache-Control': 'public, max-age=31536000, immutable' };
const page = (html: string) => new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
/** Node cannot build the request of a page (`mode: 'navigate'`): the tests send an object with its address. */
const addressOf = (request: RequestInfo | URL) =>
    new URL(typeof request === 'object' && 'url' in request ? request.url : request, ORIGIN);

async function textOf(answer: Promise<Response | null>) {
    const response = await answer;
    assert.ok(response, 'the worker answers');
    return response.text();
}

/** A browser reduced to what the worker asks it: a network that can be cut, and copies. */
function browser(context: TestContext, revision = 'a1', copies = new Map<string, Map<string, Response>>()) {
    const listeners = new Map<string, (event: unknown) => void>();
    const answers: Record<string, () => Response> = {
        [OFFLINE_PAGE]: () =>
            page('<link href="/dist/site.1.css"><a href="/echo"></a><script src="/dist/site.2.js"></script>'),
        '/dist/site.1.css': () => new Response('css', { headers: LASTING }),
        '/dist/site.2.js': () => new Response('js', { headers: LASTING }),
        '/echo': () => page('Echo'),
        '/favicon.svg': () => new Response('svg', { headers: { 'Cache-Control': 'no-cache' } }),
        '/api/immersive/levels': () => Response.json([{ id: 'metro-pulse' }, { id: 'orbit-flip' }]),
        '/api/immersive/levels/metro-pulse': () => Response.json('metro'),
        '/api/immersive/levels/orbit-flip': () => Response.json('orbit'),
        '/api/immersive/scores': () => Response.json([], { headers: LASTING }),
    };
    const network = { online: true, asked: [] as string[], cuts: [] as string[] };
    const read = (copy: Response | undefined) => copy?.clone();
    const open = (name: string) => {
        const kept = copies.get(name) ?? new Map<string, Response>();
        copies.set(name, kept);
        return {
            match: async (request: RequestInfo | URL) => read(kept.get(addressOf(request).pathname)),
            put: async (request: RequestInfo | URL, response: Response) =>
                void kept.set(addressOf(request).pathname, response),
        };
    };
    const caches = {
        open: async (name: string) => open(name),
        keys: async () => [...copies.keys()],
        delete: async (name: string) => copies.delete(name),
        match: async (request: RequestInfo | URL) =>
            read([...copies.values()].map((kept) => kept.get(addressOf(request).pathname)).find(Boolean)),
    };
    const fetch = async (request: RequestInfo | URL) => {
        const { pathname } = addressOf(request);
        network.asked.push(pathname);
        const cut = network.cuts.indexOf(pathname);
        if (cut >= 0) network.cuts.splice(cut, 1);
        if (!network.online || cut >= 0) throw new TypeError('Failed to fetch');
        return answers[pathname]?.() ?? new Response('', { status: 404 });
    };
    for (const [name, value] of Object.entries({ caches, fetch })) {
        const original = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
        context.after(() => {
            if (original) Object.defineProperty(globalThis, name, original);
            else Reflect.deleteProperty(globalThis, name);
        });
    }

    const scope: WorkerScope = {
        addEventListener: (type: string, listener: (event: never) => void) =>
            void listeners.set(type, listener as (event: unknown) => void),
        skipWaiting: async () => {},
        location: { origin: ORIGIN },
        navigator: { onLine: true },
    };
    startWorker(scope, revision);

    /** Sends an event, waits for all that it started, and gives the answer, or null when the browser is left alone. */
    const send = async (type: string, fields: object = {}) => {
        const work: Promise<unknown>[] = [];
        let answer: Promise<Response> | null = null;
        required(
            listeners.get(type),
            type
        )({
            waitUntil: (item: Promise<unknown>) => void work.push(item),
            respondWith: (item: Promise<Response>) => void (answer = item),
            ...fields,
        });
        const response = await (answer as Promise<Response> | null);
        for (const item of work) await item;
        return response;
    };
    const ask = (path: string, mode = 'cors', method = 'GET') =>
        send('fetch', { request: { url: new URL(path, ORIGIN).href, mode, method } });
    return { send, ask, open: (path: string) => ask(path, 'navigate'), network, copies };
}

void test('the offline page is ready with its files as soon as the worker is installed', async (context) => {
    const { send, open, ask, network } = browser(context);
    await send('install');
    network.online = false;
    assert.match(await textOf(open('/a-propos')), /site\.1\.css/);
    assert.equal(await textOf(ask('/dist/site.1.css')), 'css');
});

void test('a page comes from the server as long as it answers, then from its copy', async (context) => {
    const { open, network } = browser(context);
    await open('/echo');
    await open('/echo');
    assert.equal(network.asked.filter((path) => path === '/echo').length, 2);
    network.online = false;
    assert.equal(await textOf(open('/echo')), 'Echo');
});

void test('files are left to the browser until a page cannot be reached', async (context) => {
    const { send, ask, open, network } = browser(context);
    await send('install');
    assert.equal(await ask('/dist/site.1.css'), null);
    network.online = false;
    await open('/echo');
    assert.ok(await ask('/dist/site.1.css'));
    network.online = true;
    await open('/echo');
    assert.equal(await ask('/dist/site.1.css'), null);
});

void test('only the files that never change are copied, once', async (context) => {
    const { send, copies, network } = browser(context);
    const files = ['/dist/site.1.css', '/favicon.svg', '/api/immersive/scores', 'https://other.test/a.js'];
    await send('message', { data: files.map((file) => new URL(file, ORIGIN).href) });
    await send('message', { data: files });
    assert.deepEqual([...required(copies.get('jeremy-lab-a1'), 'copies').keys()], ['/dist/site.1.css']);
    assert.deepEqual(network.asked, ['/dist/site.1.css', '/favicon.svg', '/favicon.svg']);
});

void test('a download cut with the page that is left is asked again, and a lost file never stops the next ones', async (context) => {
    const { send, copies, network } = browser(context);
    network.cuts = ['/dist/site.1.css', '/dist/site.2.js', '/dist/site.2.js'];
    const kept = () => [...required(copies.get('jeremy-lab-a1'), 'copies').keys()];
    await assert.rejects(send('message', { data: ['/dist/site.2.js', '/dist/site.1.css'] }));
    assert.deepEqual(kept(), ['/dist/site.1.css']);
    await send('message', { data: ['/dist/site.2.js', '/dist/site.1.css'] });
    assert.deepEqual(kept(), ['/dist/site.1.css', '/dist/site.2.js']);
});

void test('a worker that misses a file of the offline page is not installed: the browser tries again later', async (context) => {
    const { send, network } = browser(context);
    network.cuts = ['/dist/site.2.js', '/dist/site.2.js'];
    await assert.rejects(send('install'));
});

void test('a game finds its levels again without a network, and nothing else of the API is copied', async (context) => {
    const { ask, network } = browser(context);
    await ask('/api/immersive/levels');
    network.online = false;
    assert.match(await textOf(ask('/api/immersive/levels')), /metro-pulse/);
    // Never the offline page in place of data.
    await assert.rejects(ask('/api/immersive/levels/orbit-flip'), TypeError);
    assert.equal(await ask('/api/immersive/scores'), null);
    assert.equal(await ask('/api/immersive/levels', 'cors', 'POST'), null);
});

void test('a single visit is enough: the page opened before the worker is copied, with every level of its game', async (context) => {
    const { send, open, ask, network } = browser(context);
    const data = [`${ORIGIN}/api/immersive/levels`, `${ORIGIN}/api/immersive/levels/metro-pulse`, '/dist/site.2.js'];
    const message = { data, source: { url: `${ORIGIN}/echo` } };
    await send('message', message);
    await send('message', message);
    assert.equal(new Set(network.asked).size, network.asked.length, 'nothing is asked for twice');
    network.online = false;
    assert.equal(await textOf(open('/echo')), 'Echo');
    assert.equal(await textOf(ask('/api/immersive/levels/orbit-flip')), '"orbit"');
    assert.equal(await textOf(ask('/dist/site.2.js')), 'js');
});

void test('a new version of the site drops the copies of the previous one', async (context) => {
    const { send, copies } = browser(context, 'b2', new Map([['jeremy-lab-a1', new Map()]]));
    await send('install');
    await send('activate');
    assert.deepEqual([...copies.keys()], ['jeremy-lab-b2']);
});
