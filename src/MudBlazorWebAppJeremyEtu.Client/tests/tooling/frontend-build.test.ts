import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isStandalone } from '../../Scripts/host/blazor-host.ts';

const client = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, client), 'utf8');

void test('Oxlint enforces correctness, undefined names and dead stores', () => {
    const oxlint = JSON.parse(read('.oxlintrc.json'));
    assert.equal(oxlint.categories.correctness, 'error');
    for (const rule of [
        'no-undef',
        'no-useless-assignment',
        'no-unused-vars',
        'no-const-assign',
        'no-unreachable',
        'no-unsafe-optional-chaining',
        'preserve-caught-error',
    ]) {
        const severity = oxlint.rules[rule];
        assert.equal(Array.isArray(severity) ? severity[0] : severity, 'error');
    }
    const pkg = JSON.parse(read('package.json'));
    assert.match(pkg.scripts.lint, /^oxlint /);
});

void test('standalone roots are added only when index.html supplies an #app element', (context) => {
    const scope = globalThis as unknown as { document?: unknown };
    const original = scope.document;
    context.after(() => {
        if (original === undefined) delete scope.document;
        else scope.document = original;
    });
    const fake = { getElementById: (id: string): object | null => (id === 'app' ? {} : null) };
    scope.document = fake;
    assert.equal(isStandalone(), true);
    fake.getElementById = () => null;
    assert.equal(isStandalone(), false);
});

void test('browser dependencies and build tools use exact versions that match the lockfile', () => {
    const pkg = JSON.parse(read('package.json'));
    const lock = JSON.parse(read('package-lock.json'));
    for (const [name, version] of Object.entries<string>({ ...pkg.dependencies, ...pkg.devDependencies })) {
        assert.match(version, /^\d+\.\d+\.\d+$/, `${name} must use an exact stable version.`);
        assert.equal(lock.packages[`node_modules/${name}`].version, version, name);
    }
    for (const name of ['three', '@microsoft/signalr', 'vite', 'typescript']) {
        assert.ok(pkg.dependencies[name] ?? pkg.devDependencies[name], `${name} is missing from package.json.`);
    }
});

void test('every Vite entry exists and Blazor loads only the bundled output', () => {
    const config = read('vite.config.ts');
    const entries = [...config.matchAll(/entry\('([\w-]+)'\)|'(Scripts\/[\w/.-]+\.ts)'/g)];
    assert.ok(entries.length >= 5, 'the five browser entry points are declared');
    for (const name of ['journey', 'echo', 'immersive', 'draw']) {
        assert.ok(existsSync(new URL(`Scripts/entries/${name}.ts`, client)), `${name} entry`);
    }
    assert.ok(existsSync(new URL('Scripts/echo/Standalone.ts', client)));
    for (const page of [
        'Pages/Journey/Journey.Lifecycle.cs',
        'Pages/Echo/Echo.razor',
        'Pages/Immersive/Immersive.Lifecycle.cs',
        'Pages/Draw/Draw.razor',
    ]) {
        assert.match(read(page), /"\.\/dist\/(journey|echo|immersive|draw)\.js"/, page);
    }
});

void test('application modules use one bundled Three.js and never import from a CDN', () => {
    const files = readdirSync(new URL('Scripts', client), { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.ts'))
        .map((file) => new URL(`Scripts/${file}`, client));
    assert.ok(files.length > 100);
    for (const file of files) {
        assert.doesNotMatch(
            readFileSync(file, 'utf8'),
            /from\s+['"]https?:\/\//,
            `${file.pathname} imports from a URL instead of an npm package.`
        );
    }
    for (const html of ['wwwroot/index.html', 'wwwroot/echo/game.html']) {
        assert.doesNotMatch(read(html), /type="importmap" id="browser-imports"|cdn\.jsdelivr\.net/, html);
    }
});
