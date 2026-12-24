import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const server = new URL('../../../JeremyEtu/', import.meta.url);
const root = new URL('wwwroot/', server);

interface Icon {
    src: string;
    sizes: string;
    purpose?: string;
}

const manifest = JSON.parse(readFileSync(new URL('site.webmanifest', root), 'utf8')) as {
    id: string;
    name: string;
    lang: string;
    start_url: string;
    scope: string;
    display: string;
    theme_color: string;
    background_color: string;
    icons: Icon[];
    shortcuts: { name: string; url: string; icons: Icon[] }[];
};

void test('the site can be installed under its own name', () => {
    const { id, name, lang, start_url: start, scope, display } = manifest;
    assert.deepEqual([id, name, lang, start, scope, display], ['/', 'Jeremy Lab', 'fr', '/', '/', 'standalone']);
    assert.ok(name.length <= 12, 'a longer name is cut under the icon of a phone');
});

void test('an installed site opens on the colour of its dark pages', () => {
    const theme = readFileSync(new URL('Components/SiteTheme.cs', server), 'utf8');
    assert.ok(theme.includes(`"${manifest.background_color}"`), manifest.background_color);
    assert.equal(manifest.theme_color, manifest.background_color);
});

void test('every icon has the size it announces, and one leaves room for the shape of the device', () => {
    const icons = [...manifest.icons, ...manifest.shortcuts.flatMap((shortcut) => shortcut.icons)];
    for (const { src, sizes } of icons) {
        const bytes = readFileSync(new URL(`.${src}`, root));
        assert.equal(bytes.toString('ascii', 1, 4), 'PNG', src);
        assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, sizes, src);
    }
    for (const size of ['192x192', '512x512']) {
        assert.ok(
            manifest.icons.some((icon) => icon.sizes === size && !icon.purpose),
            size
        );
    }
    assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable'));
});

void test('every shortcut opens a page of the site', () => {
    const pages = readdirSync(new URL('Components/Pages', server))
        .map((file) => readFileSync(new URL(`Components/Pages/${file}`, server), 'utf8'))
        .flatMap((page) => Array.from(page.matchAll(/^@page "([^"]+)"/gm), ([, route]) => route));
    assert.ok(manifest.shortcuts.length > 0);
    for (const { url } of manifest.shortcuts) assert.ok(pages.includes(url), url);
});
