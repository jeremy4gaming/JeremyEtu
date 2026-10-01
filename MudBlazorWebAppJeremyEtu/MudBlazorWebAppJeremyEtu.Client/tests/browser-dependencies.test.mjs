import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createImportMap, rewrite } from '../tools/browser-dependencies.mjs';
import { isStandalone } from '../wwwroot/js/blazor-host.js';

const client = new URL('../', import.meta.url);

test('Oxlint alone enforces correctness, undefined names and dead stores', () => {
    const oxlint = JSON.parse(readFileSync(new URL('.oxlintrc.json', client), 'utf8'));
    assert.equal(oxlint.categories.correctness, 'error');
    for (const rule of ['no-undef', 'no-useless-assignment', 'no-unused-vars', 'no-const-assign', 'no-unreachable', 'no-unsafe-optional-chaining', 'preserve-caught-error']) {
        const severity = oxlint.rules[rule];
        assert.equal(Array.isArray(severity) ? severity[0] : severity, 'error');
    }
    const pkg = JSON.parse(readFileSync(new URL('package.json', client), 'utf8'));
    assert.deepEqual(Object.keys(pkg.devDependencies), ['oxlint']);
    assert.match(pkg.scripts.lint, /^oxlint /);
});

test('standalone roots are added only when index.html supplies an #app element', context => {
    const original = globalThis.document;
    context.after(() => {
        if (original === undefined) delete globalThis.document;
        else globalThis.document = original;
    });
    globalThis.document = { getElementById: id => id === 'app' ? {} : null };
    assert.equal(isStandalone(), true);
    globalThis.document.getElementById = () => null;
    assert.equal(isStandalone(), false);
});

test('server and standalone browser maps match the locked dependency versions', () => {
    assert.deepEqual(rewrite({ check: true }), []);
    const pkg = JSON.parse(readFileSync(new URL('package.json', client), 'utf8'));
    const lock = JSON.parse(readFileSync(new URL('package-lock.json', client), 'utf8'));
    assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies);
    for (const [name, version] of Object.entries(pkg.dependencies)) {
        assert.equal(lock.packages[`node_modules/${name}`].version, version);
    }
});

test('WebGL, WebGPU, TSL and all addons resolve to the same Three.js release', () => {
    const { imports } = createImportMap();
    const threeUrls = Object.entries(imports).filter(([key]) => key === 'three' || key.startsWith('three/'));
    const versions = new Set(threeUrls.map(([, url]) => url.match(/three@([^/]+)/)[1]));
    assert.equal(versions.size, 1);
    assert.match(imports.three, /\/build\/three\.module\.js$/);
    assert.match(imports['three/addons/'], /\/examples\/jsm\/$/);
});

test('application modules never bypass the shared browser dependency map', () => {
    const files = readdirSync(new URL('wwwroot/js', client), { recursive: true })
        .filter(file => file.endsWith('.js')).map(file => new URL(`wwwroot/js/${file}`, client));
    files.push(...readdirSync(new URL('Pages', client))
        .filter(file => file.endsWith('.js')).map(file => new URL(`Pages/${file}`, client)));
    for (const file of files) {
        assert.doesNotMatch(readFileSync(file, 'utf8'), /from\s+['"]https:\/\/[^'"]+(?:three@|signalr@)/,
            `${file.pathname} embeds a dependency version instead of using the import map.`);
    }
});
