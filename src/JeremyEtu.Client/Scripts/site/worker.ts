// The site without a network. The pages and the levels of the games come from the server as long as it answers; then from
// the copies made here, or from the offline page when there is none. The files are left to the browser, which keeps them
// for good by itself: the copies of this worker are only used once the server could not be reached.
export const OFFLINE_PAGE = '/hors-ligne';

interface WorkEvent extends Event {
    waitUntil(work: Promise<unknown>): void;
}

interface InstallEvent extends WorkEvent {
    /** Not in Firefox yet. */
    addRoutes?(rule: { condition: { requestMode: RequestMode }; source: string }): Promise<void>;
}

interface AskEvent extends WorkEvent {
    readonly request: Request;
    respondWith(answer: Promise<Response>): void;
}

interface TellEvent extends WorkEvent {
    readonly data: unknown;
    /** The page that speaks. */
    readonly source: { readonly url: string } | null;
}

/** The part of ServiceWorkerGlobalScope used here: TypeScript cannot load the types of a page and of a worker together. */
export interface WorkerScope {
    addEventListener(type: 'install', listener: (event: InstallEvent) => void): void;
    addEventListener(type: 'activate', listener: (event: WorkEvent) => void): void;
    addEventListener(type: 'fetch', listener: (event: AskEvent) => void): void;
    addEventListener(type: 'message', listener: (event: TellEvent) => void): void;
    skipWaiting(): Promise<void>;
    readonly location: { readonly origin: string };
    readonly navigator: { readonly onLine: boolean };
}

/** The addresses of the API have no extension. A film is asked for piece by piece, which a copy cannot answer. */
const isFile = ({ pathname }: URL) => /\.(?!mp4$)\w+$/.test(pathname);
const isLevel = ({ pathname }: URL) => /^\/api\/\w+\/levels\b/.test(pathname);
const isListOfLevels = ({ pathname }: URL) => /^\/api\/\w+\/levels$/.test(pathname);
const isText = (response: Response) =>
    response.status === 200 && /^(?:text\/html|application\/json)/.test(response.headers.get('Content-Type') ?? '');
/** Its name changes with its content: a copy is never out of date. */
const isLasting = (response: Response) =>
    response.status === 200 && (response.headers.get('Cache-Control') ?? '').includes('immutable');

/** Each revision of the site has its own copies: the ones of the previous version go away with it. */
export function startWorker(scope: WorkerScope, revision: string) {
    const name = `jeremy-lab-${revision}`;
    let unreachable = false;

    async function prepare() {
        const response = await fetch(OFFLINE_PAGE);
        if (!isText(response)) throw new Error(`${OFFLINE_PAGE}: ${response.status}`);
        const html = await response.clone().text();
        await (await caches.open(name)).put(OFFLINE_PAGE, response);
        await keepFiles(Array.from(html.matchAll(/(?:href|src)="(\/[^"]+)"/g), ([, address]) => address ?? ''));
    }

    /** One by one, to leave the network to the page. A file that fails never stops the next ones. */
    async function keepFiles(addresses: readonly string[]) {
        const cache = await caches.open(name);
        const keep = async (file: URL) => {
            const response = await fetch(file, { cache: 'force-cache' });
            if (isLasting(response)) await cache.put(file, response);
        };
        let failure: unknown;
        for (const file of addresses.map((address) => new URL(address, scope.location.origin))) {
            if (file.origin !== scope.location.origin || !isFile(file) || (await cache.match(file))) continue;
            // Firefox and Safari cut the downloads of a page that is left, and with them the ones the worker shared.
            await keep(file)
                .catch(() => keep(file))
                .catch((error: unknown) => (failure = error));
        }
        if (failure) throw failure;
    }

    /** The first page was open before this worker: it is copied now. So are all the levels of a game, played or not. */
    async function keepAnswers(page: string | undefined, addresses: readonly string[]) {
        if (page) await keepAnswer(page);
        for (const list of addresses.map((address) => new URL(address, scope.location.origin)).filter(isListOfLevels)) {
            const levels = (await (await keepAnswer(list.href)).json()) as { id: string }[];
            for (const { id } of levels) await keepAnswer(`${list.href}/${id}`);
        }
    }

    async function keepAnswer(address: string) {
        return (await (await caches.open(name)).match(address)) ?? ask(new Request(address));
    }

    /** The server first, then its last answer. */
    async function ask(request: Request) {
        const cache = await caches.open(name);
        try {
            const response = await fetch(request);
            unreachable = false;
            // The copy is made before the answer: the one of the server has already won the race described below.
            if (isText(response) && !new URL(request.url).search) await cache.put(request, response.clone());
            return response;
        } catch (error) {
            unreachable = true;
            const copy = await cache.match(request, { ignoreSearch: true });
            const instead = copy ?? (request.mode === 'navigate' ? await cache.match(OFFLINE_PAGE) : undefined);
            if (!instead) throw error;
            return instead;
        }
    }

    scope.addEventListener('install', (event) => {
        void scope.skipWaiting();
        // The browser asks the server at the same time as this worker, and takes the first answer: online, a page never
        // waits for the worker to start.
        const race = { condition: { requestMode: 'navigate' }, source: 'race-network-and-fetch-handler' } as const;
        event.waitUntil(Promise.all([prepare(), event.addRoutes?.(race)]));
    });

    scope.addEventListener('activate', (event) => {
        const forget = async () => {
            for (const other of await caches.keys()) if (other !== name) await caches.delete(other);
        };
        event.waitUntil(forget());
    });

    scope.addEventListener('fetch', (event) => {
        const { request } = event;
        const url = new URL(request.url);
        if (request.method !== 'GET' || url.origin !== scope.location.origin) return;
        if (request.mode === 'navigate' || isLevel(url)) event.respondWith(ask(request));
        else if ((unreachable || !scope.navigator.onLine) && isFile(url)) {
            event.respondWith(caches.match(request).then((copy) => copy ?? fetch(request)));
        }
    });

    // A page says which files it is made of (Scripts/site/offline.ts).
    scope.addEventListener('message', (event) => {
        const { data, source } = event;
        if (!Array.isArray(data)) return;
        const addresses = data.filter((item) => typeof item === 'string');
        event.waitUntil(Promise.all([keepFiles(addresses), keepAnswers(source?.url, addresses)]));
    });
}
