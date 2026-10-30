import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const client = new URL('../../', import.meta.url);
// Scripts that carry "// @ts-check". This number may only go up: type a file, add the header,
// raise the floor. 122 scripts exist today; 36 still report errors against @types/three / TSL.
const MIN_CHECKED_SCRIPTS = 86;

const scripts = readdirSync(new URL('Scripts', client), { recursive: true })
    .filter(file => file.endsWith('.js'))
    .map(file => ({ file, source: readFileSync(new URL(`Scripts/${file}`, client), 'utf8') }));

test('the number of type-checked scripts never goes down', () => {
    const checked = scripts.filter(({ source }) => /^\uFEFF?\/\/ @ts-check/.test(source));
    assert.ok(checked.length >= MIN_CHECKED_SCRIPTS, `only ${checked.length} scripts carry // @ts-check (floor: ${MIN_CHECKED_SCRIPTS}).`);
});

test('every script marked // @ts-check passes the TypeScript compiler', () => {
    const tsc = new URL('node_modules/typescript/bin/tsc', client);
    const result = spawnSync(process.execPath, [tsc.pathname, '--noEmit', '-p', new URL('tsconfig.json', client).pathname], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`.slice(0, 4000));
});
