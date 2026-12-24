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
const configPath = fileURLToPath(new URL('.oxlintrc.json', client));

function lint(source: string) {
    const directory = mkdtempSync(join(tmpdir(), 'jeremy-oxlint-canary-'));
    try {
        const file = join(directory, 'canary.js');
        writeFileSync(file, source, 'utf8');
        const result = spawnSync(process.execPath, [executable, '--config', configPath, '--no-ignore', file], {
            cwd: fileURLToPath(client),
            encoding: 'utf8',
        });
        if (result.error) throw result.error;
        return { status: result.status, diagnostics: `${result.stdout}\n${result.stderr}` };
    } finally {
        // Only the unique directory created above, never existing user files.
        rmSync(directory, { recursive: true, force: true });
    }
}

const canaries: [string, string][] = [
    ['no-undef', 'undeclaredRuntimeFunction();'],
    ['no-useless-assignment', 'let value = 1; value = 2; console.log(value);'],
    ['no-const-assign', 'const value = 1; value = 2; console.log(value);'],
];
for (const [rule, source] of canaries) {
    void test(`Oxlint rejects a real ${rule} violation`, () => {
        const result = lint(source);
        assert.notEqual(result.status, 0, `${rule} silently stopped detecting mistakes.`);
        assert.ok(result.diagnostics.includes(rule), result.diagnostics);
    });
}

void test('Oxlint accepts browser globals and values assigned on both branches', () => {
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

void test('one lint standard for the whole solution, with a single exception for the tests', () => {
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    // A test may well compare two constants, to guard them, or look at a fake object before it is filled.
    const inTests = { files: ['tests/**'], rules: { 'typescript/no-unnecessary-condition': 'off' } };
    assert.deepEqual(config.overrides, [inTests], 'the same rules apply to every file');
    for (const rule of ['no-floating-promises', 'no-misused-promises', 'require-array-sort-compare']) {
        assert.equal(config.rules[`typescript/${rule}`], 'error', `${rule} is part of the common standard`);
    }
});
