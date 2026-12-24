import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { GAMES, PAGES, STYLES } from '../../tools/build.ts';

const client = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, client), 'utf8');
const filesOf = (folder: string) => readdirSync(new URL(folder, client), { recursive: true, encoding: 'utf8' });
const namesIn = (folder: string, extension: string) =>
    readdirSync(new URL(folder, client))
        .filter((file) => file.endsWith(extension))
        .map((file) => file.slice(0, -extension.length))
        .toSorted();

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

void test('the build makes every entry and every style sheet, and MSBuild waits for its last file', () => {
    assert.deepEqual([...GAMES, ...PAGES].toSorted(), namesIn('Scripts/entries', '.ts'));
    const sheets = namesIn('Styles', '.css');
    const imported = sheets.flatMap((name) =>
        Array.from(read(`Styles/${name}.css`).matchAll(/@import '\.\/(\w+)\.css'/g), ([, sheet = '']) => sheet)
    );
    assert.deepEqual([...new Set([...STYLES, ...imported])].toSorted(), sheets);
    assert.match(read('JeremyEtu.Client.csproj'), new RegExp(`Outputs="wwwroot/dist/${PAGES.at(-1)}\\.js"`));
});

void test('each component asks for the script of its own page', () => {
    for (const [component, script] of [
        ['Islands/Journey/JourneyEngine.cs', 'journey'],
        ['Islands/Immersive/ImmersiveIsland.razor.cs', 'immersive'],
        ['Islands/Draw/DrawIsland.razor', 'draw'],
    ] as const) {
        assert.ok(read(component).includes(`"./dist/${script}.js"`), component);
    }
});

void test('no script comes from another site', () => {
    const files = filesOf('Scripts').filter((file) => file.endsWith('.ts'));
    assert.ok(files.length > 100);
    for (const file of files) assert.doesNotMatch(read(`Scripts/${file}`), /from\s+['"]https?:\/\//, file);
});
