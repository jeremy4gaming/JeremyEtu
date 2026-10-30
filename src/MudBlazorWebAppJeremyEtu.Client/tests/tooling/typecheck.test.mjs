import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const client = new URL('../../', import.meta.url);

const files = readdirSync(new URL('Scripts', client), { recursive: true }).filter(file => /\.(js|ts)$/.test(file));
const scripts = files.map(file => ({ file, source: readFileSync(new URL(`Scripts/${file}`, client), 'utf8') }));

test('every script under Scripts/ is TypeScript', () => {
    assert.deepEqual(files.filter(file => file.endsWith('.js')), [], 'JavaScript files under Scripts/');
    assert.ok(files.length > 100, 'the scripts are found');
});

test('no type error is silenced', () => {
    const suppressed = scripts.filter(({ source }) => /@ts-(ignore|expect-error|nocheck)\b/.test(source)).map(({ file }) => file);
    assert.deepEqual(suppressed, [], `scripts that silence the compiler: ${suppressed.join(', ')}`);
});

test('every script passes the TypeScript compiler in strict mode', () => {
    const tsc = new URL('node_modules/typescript/bin/tsc', client);
    const result = spawnSync(process.execPath, [tsc.pathname, '--noEmit', '-p', new URL('tsconfig.json', client).pathname], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`.slice(0, 4000));
});
