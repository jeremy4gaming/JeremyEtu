// Node ignores a missing test file without any error: a script that names a renamed test would pass and run nothing.
// This test fails when a path matches no file, and when a test file is run by no named suite (test:coverage runs
// everything, so it does not count).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const client = fileURLToPath(new URL('../../', import.meta.url));
const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    scripts: Record<string, string>;
};

const suites = Object.entries(scripts).filter(([name]) => name.startsWith('test:') && name !== 'test:coverage');

function testPaths(command: string): string[] {
    return command
        .split(/\s+/)
        .map((token) => token.replace(/^"|"$/g, ''))
        .filter((token) => token.startsWith('tests/'));
}

function matchesOf(path: string): string[] {
    if (path.includes('*')) return globSync(path, { cwd: client });
    return existsSync(client + path) ? [path] : [];
}

void test('every test path named in a suite matches at least one file', () => {
    for (const [name, command] of suites) {
        for (const path of testPaths(command)) {
            assert.ok(matchesOf(path).length > 0, `${name} cites ${path}, which matches no file`);
        }
    }
});

void test('every test file is run by a named suite', () => {
    const run = new Set(suites.flatMap(([, command]) => testPaths(command).flatMap(matchesOf)));
    const unrun = globSync('tests/**/*.test.ts', { cwd: client }).filter((file) => !run.has(file));
    assert.deepEqual(unrun, [], 'add these files to a test:* script in package.json');
});
