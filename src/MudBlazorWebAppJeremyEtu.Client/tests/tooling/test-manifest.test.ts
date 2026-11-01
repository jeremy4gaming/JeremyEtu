// Node ignore sans erreur un fichier de test introuvable : un script qui cite un test renommé
// passe donc en silence sans rien exécuter. Ce test échoue dès qu'un chemin ne correspond à aucun fichier,
// et dès qu'un fichier de test n'est lancé par aucune suite nommée (test:coverage lance tout, il est exclu).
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
