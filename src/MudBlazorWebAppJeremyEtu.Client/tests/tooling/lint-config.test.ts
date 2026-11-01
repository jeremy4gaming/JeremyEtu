// Exercise the actual pinned Oxlint binary, not just configuration strings.
// The two nursery rules must keep detecting mistakes after a linter upgrade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const client = new URL('../../', import.meta.url);
const oxlintPackage = new URL('node_modules/oxlint/', client);
const { bin } = JSON.parse(readFileSync(new URL('package.json', oxlintPackage), 'utf8'));
const executable = fileURLToPath(new URL(bin.oxlint, oxlintPackage));
const config = fileURLToPath(new URL('.oxlintrc.json', client));

function lint(source: string) {
    const directory = mkdtempSync(join(tmpdir(), 'jeremy-oxlint-canary-'));
    try {
        const file = join(directory, 'canary.js');
        writeFileSync(file, source, 'utf8');
        const result = spawnSync(process.execPath, [executable, '--config', config, '--no-ignore', file],
            { cwd: fileURLToPath(client), encoding: 'utf8' });
        if (result.error) throw result.error;
        return { status: result.status, diagnostics: `${result.stdout}\n${result.stderr}` };
    } finally {
        // Only the unique directory created above, never existing user files.
        rmSync(directory, { recursive: true, force: true });
    }
}

for (const [rule, source] of [
    ['no-undef', 'undeclaredRuntimeFunction();'],
    ['no-useless-assignment', 'let value = 1; value = 2; console.log(value);'],
    ['no-const-assign', 'const value = 1; value = 2; console.log(value);']
]) {
    test(`Oxlint rejects a real ${rule} violation`, () => {
        const result = lint(source);
        assert.notEqual(result.status, 0, `${rule} silently stopped detecting mistakes.`);
        assert.ok(result.diagnostics.includes(rule), result.diagnostics);
    });
}

test('Oxlint accepts browser globals and values assigned on both branches', () => {
    const result = lint(`
        export function resize(canvas, compact) {
            let width;
            if (compact) width = 320;
            else width = canvas.clientWidth;
            requestAnimationFrame(() => { canvas.width = width; });
        }
    `);
    assert.equal(result.status, 0, result.diagnostics);
});

test('Oxlint enforces the Immersive size limits on functions and modules', () => {
    const directory = mkdtempSync(join(tmpdir(), 'jeremy-oxlint-size-'));
    try {
        const sizeConfig = join(directory, 'size.json');
        writeFileSync(sizeConfig, JSON.stringify({ rules: { 'max-lines-per-function': ['error', { max: 3 }], 'max-lines': ['error', { max: 4 }] } }));
        const file = join(directory, 'long.js');
        writeFileSync(file, 'export function a() {\n    const x = 1;\n    const y = 2;\n    return x + y;\n}\n', 'utf8');
        const result = spawnSync(process.execPath, [executable, '--config', sizeConfig, '--no-ignore', file],
            { cwd: directory, encoding: 'utf8' });
        const diagnostics = `${result.stdout}\n${result.stderr}`;
        assert.notEqual(result.status, 0, diagnostics);
        assert.match(diagnostics, /max-lines-per-function/);
        assert.match(diagnostics, /max-lines\b/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('the project config applies size limits to the Immersive game code', () => {
    const rules = JSON.parse(readFileSync(config, 'utf8')).overrides;
    for (const files of [['Scripts/immersive/**/*.ts'], ['Scripts/entries/immersive.ts']]) {
        const override = rules.find((entry: { files: string[] }) => JSON.stringify(entry.files) === JSON.stringify(files));
        assert.ok(override, `Missing size limits for ${files.join(',')}`);
        assert.equal(override.rules['max-lines-per-function'][1].max, 90);
        assert.ok(override.rules['max-lines'][1].max >= 500);
    }
});

