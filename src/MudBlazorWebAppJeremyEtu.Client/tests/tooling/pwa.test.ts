import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const client = new URL('../../', import.meta.url);
const server = new URL('../MudBlazorWebAppJeremyEtu/', client);
const read = (path: string) => readFileSync(new URL(path, server), 'utf8');

interface Icon {
    src: string;
    sizes: string;
    type: string;
    purpose?: string;
}
interface Shortcut {
    name: string;
    url: string;
    icons?: Icon[];
}

const manifest = JSON.parse(read('wwwroot/site.webmanifest')) as {
    id: string;
    name: string;
    short_name: string;
    lang: string;
    start_url: string;
    scope: string;
    display: string;
    theme_color: string;
    background_color: string;
    icons: Icon[];
    shortcuts: Shortcut[];
};

void test('manifeste PWA : identité, portée et mode autonome', () => {
    assert.equal(manifest.id, '/');
    assert.equal(manifest.name, 'Jeremy Lab');
    assert.equal(manifest.short_name, 'Jeremy Lab');
    assert.equal(manifest.lang, 'fr');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.scope, '/');
    assert.equal(manifest.display, 'standalone');
    assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
    assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
});

void test('manifeste PWA : icônes 192/512 et variante maskable valides', () => {
    for (const size of ['192x192', '512x512']) {
        assert.ok(
            manifest.icons.some((icon) => icon.sizes === size && (icon.purpose ?? 'any').split(' ').includes('any')),
            `icône ${size} manquante`
        );
    }
    assert.ok(
        manifest.icons.some((icon) => icon.sizes === '512x512' && (icon.purpose ?? '').split(' ').includes('maskable')),
        'icône maskable manquante'
    );

    for (const icon of manifest.icons) {
        const file = new URL(`wwwroot${icon.src}`, server);
        assert.ok(existsSync(file), `${icon.src} introuvable`);
        const bytes = readFileSync(file);
        assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG', `${icon.src} doit être un PNG`);
        const [width, height] = icon.sizes.split('x').map(Number);
        assert.equal(bytes.readUInt32BE(16), width, `${icon.src} largeur`);
        assert.equal(bytes.readUInt32BE(20), height, `${icon.src} hauteur`);
    }
});

void test('raccourcis du manifeste : routes du site et icônes existantes', () => {
    const routes = new Set([
        '/',
        '/jeux',
        '/projets',
        '/contact',
        '/a-propos',
        '/mentions-legales',
        '/journey',
        '/echo',
        '/immersive',
        '/draw',
        '/demo',
    ]);
    assert.ok(manifest.shortcuts.length > 0);
    for (const shortcut of manifest.shortcuts) {
        assert.ok(routes.has(shortcut.url), `route inconnue : ${shortcut.url}`);
        for (const icon of shortcut.icons ?? []) {
            assert.ok(existsSync(new URL(`wwwroot${icon.src}`, server)), `${shortcut.url} : ${icon.src} introuvable`);
        }
    }
});

void test('service worker : précache, repli hors ligne et exclusions réseau', () => {
    const sw = read('wwwroot/sw.js');
    assert.ok(sw.includes("addEventListener('install'"));
    assert.ok(sw.includes("addEventListener('activate'"));
    assert.ok(sw.includes("addEventListener('fetch'"));
    assert.ok(sw.includes("const OFFLINE_URL = '/offline.html'"));
    assert.ok(sw.includes("request.mode === 'navigate'"));
    assert.ok(sw.includes('caches.match(OFFLINE_URL)'));
    assert.ok(sw.includes('/^\\/_blazor'), 'la négociation Blazor ne doit jamais être mise en cache');
    assert.ok(sw.includes('/^\\/api'), "l'API ne doit jamais être mise en cache");
    assert.ok(sw.includes('MAX_RUNTIME_ENTRIES'), 'le cache runtime doit être borné');

    assert.ok(existsSync(new URL('wwwroot/offline.html', server)), 'page de repli manquante');
    const offline = read('wwwroot/offline.html');
    assert.match(offline, /<html lang="fr">/);
    assert.doesNotMatch(
        offline,
        /<script/i,
        'la page de repli doit rester sans script : elle reçoit la CSP sans nonce'
    );
});

void test('App.razor déclare le manifeste et les métadonnées mobiles, et charge les modules de l’hôte', () => {
    const app = read('Components/App.razor');
    assert.ok(app.includes('<link rel="manifest" href="@Assets["site.webmanifest"]" />'));
    assert.ok(app.includes('name="theme-color"'));
    assert.ok(app.includes('name="apple-mobile-web-app-capable"'));
    assert.ok(app.includes('name="apple-mobile-web-app-title"'));
    assert.ok(app.includes('<script src="@Assets["dist/theme.js"]"></script>'));
    assert.ok(app.includes('<script src="@Assets["dist/motion.js"]"></script>'));
    assert.ok(app.includes('<script src="@Assets["dist/intro.js"]"></script>'));
    assert.doesNotMatch(app, /<script nonce="@Nonce">/, 'le JS inline doit vivre dans Scripts/, sous lint et tsc');
});

void test('le service worker est enregistré par le module de l’hôte', () => {
    const app = readFileSync(new URL('Scripts/host/app.ts', client), 'utf8');
    assert.ok(app.includes("navigator.serviceWorker.register('/sw.js')"));
});
