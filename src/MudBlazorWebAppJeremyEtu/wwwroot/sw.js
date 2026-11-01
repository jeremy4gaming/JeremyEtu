// Jeremy Lab — service worker.
// Objectif : application installable, démarrage plus rapide et repli hors ligne.
// Les pages sont servies par le réseau en priorité (jamais de HTML périmé tant que le serveur
// répond) et conservées pour une lecture hors ligne ; les fichiers statiques passent en
// stale-while-revalidate. Incrémenter VERSION à chaque déploiement qui doit purger les caches.

const VERSION = 'jeremy-lab-v2';
const PRECACHE = `${VERSION}-precache`;
const RUNTIME = `${VERSION}-runtime`;
const OFFLINE_URL = '/offline.html';
const MAX_RUNTIME_ENTRIES = 600; // les ~200 fichiers wasm de Blazor + les modèles et sons du site

const PRECACHE_URLS = [
    OFFLINE_URL,
    '/site.webmanifest',
    '/favicon.svg',
    '/favicon-32x32.png',
    '/apple-touch-icon.png',
    '/icon-192.png',
    '/icon-512.png',
    '/icon-maskable-512.png'
];

// Routes qui ne doivent jamais être mises en cache : négociation Blazor, API, santé, outils.
const NETWORK_ONLY = [
    /^\/_blazor(?:\/|$)/,
    /^\/api(?:\/|$)/,
    /^\/scalar(?:\/|$)/,
    /^\/health(?:\/|$)/,
    /^\/signin(?:\/|$)/,
    /^\/signout(?:\/|$)/
];

const ASSET_PATHS = [
    /^\/dist\//,
    /^\/css\//,
    /^\/fonts\//,
    /^\/img\//,
    /^\/models\//,
    /^\/audio\//,
    /^\/echo\//,
    /^\/_content\//,
    /^\/_framework\//
];

const ASSET_EXTENSIONS = /\.(?:css|js|mjs|json|webmanifest|woff2?|ttf|otf|png|jpe?g|gif|webp|avif|svg|ico|glb|gltf|bin|wasm|mp3|ogg|wav|webm|mp4)$/i;

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(PRECACHE);
        // add() individuel : un fichier manquant ne fait pas échouer toute l'installation.
        await Promise.all(PRECACHE_URLS.map(url => cache.add(url).catch(() => undefined)));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names
            .filter(name => name !== PRECACHE && name !== RUNTIME)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET') {
        return;
    }

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) {
        return;
    }

    if (NETWORK_ONLY.some(pattern => pattern.test(url.pathname))) {
        return;
    }

    // Les requêtes Range (audio, vidéo) restent gérées par le navigateur.
    if (request.headers.has('range')) {
        return;
    }

    if (request.mode === 'navigate') {
        event.respondWith(handleNavigation(request));
        return;
    }

    if (isStaticAsset(url)) {
        event.respondWith(staleWhileRevalidate(event, request));
    }
});

function isStaticAsset(url) {
    return ASSET_EXTENSIONS.test(url.pathname) || ASSET_PATHS.some(pattern => pattern.test(url.pathname));
}

async function handleNavigation(request) {
    try {
        const response = await fetch(request);
        // Le HTML est servi avec « no-store » à cause des jetons antiforgery. On le conserve
        // quand même pour la lecture hors ligne : en ligne, le réseau reste toujours prioritaire.
        if (canCacheNavigation(request, response)) {
            const cache = await caches.open(RUNTIME);
            await cache.put(request, response.clone());
            await trim(cache);
        }
        return response;
    } catch {
        // Hors ligne : dernière version connue de la page, sinon la page de repli.
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) {
            return cached;
        }
        const offline = await caches.match(OFFLINE_URL);
        if (offline) {
            return offline;
        }
        return new Response('<!doctype html><meta charset="utf-8"><title>Hors ligne</title><p>Vous êtes hors ligne.</p>', {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
    }
}

function canCacheNavigation(request, response) {
    if (!response || !response.ok || request.url.includes('?')) {
        return false;
    }
    if (!(response.headers.get('content-type') || '').includes('text/html')) {
        return false;
    }
    return response.headers.get('vary') !== '*';
}

async function staleWhileRevalidate(event, request) {
    const cache = await caches.open(RUNTIME);
    const cached = await cache.match(request);

    const network = fetch(request).then(async response => {
        if (canCache(response)) {
            await cache.put(request, response.clone());
            await trim(cache);
        }
        return response;
    }).catch(() => undefined);

    if (cached) {
        event.waitUntil(network);
        return cached;
    }

    const response = await network;
    return response || new Response('', { status: 504, statusText: 'Hors ligne' });
}

function canCache(response) {
    if (!response || !response.ok) {
        return false;
    }
    const cacheControl = response.headers.get('cache-control') || '';
    if (/no-store/i.test(cacheControl)) {
        return false;
    }
    return response.headers.get('vary') !== '*';
}

async function trim(cache) {
    const keys = await cache.keys();
    if (keys.length <= MAX_RUNTIME_ENTRIES) {
        return;
    }
    for (const key of keys.slice(0, keys.length - MAX_RUNTIME_ENTRIES)) {
        await cache.delete(key);
    }
}
