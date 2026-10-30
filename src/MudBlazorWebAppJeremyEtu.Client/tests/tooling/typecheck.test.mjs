import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const client = new URL('../../', import.meta.url);
// Every script under Scripts/ carries "// @ts-check" and is checked in strict mode (tsconfig "strict": true).
// The header is mandatory: a script without it fails the test below.

const scripts = readdirSync(new URL('Scripts', client), { recursive: true })
    .filter(file => file.endsWith('.js'))
    .map(file => ({ file, source: readFileSync(new URL(`Scripts/${file}`, client), 'utf8') }));

test('every script carries // @ts-check', () => {
    const missing = scripts.filter(({ source }) => !/^\uFEFF?\/\/ @ts-check/.test(source)).map(({ file }) => file);
    assert.deepEqual(missing, [], `scripts without // @ts-check: ${missing.join(', ')}`);
});

test('every script passes the TypeScript compiler', () => {
    const tsc = new URL('node_modules/typescript/bin/tsc', client);
    const result = spawnSync(process.execPath, [tsc.pathname, '--noEmit', '-p', new URL('tsconfig.json', client).pathname], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`.slice(0, 4000));
});
