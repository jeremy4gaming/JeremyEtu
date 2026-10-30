// Single source of truth for Journey levels: the server's App_Data/journey-levels/*.json.
// Copies them into wwwroot/journey-levels/ (git-ignored) for the standalone client and writes
// index.json in server order (difficulty, then id). Runs before `vite build` and the journey tests.
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';

const source = new URL('../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/', import.meta.url);
const target = new URL('../wwwroot/journey-levels/', import.meta.url);

interface LevelHeader { id: string; difficulty: number }

const names = (await readdir(source)).filter(name => name.endsWith('.json')).sort();
if (names.length === 0) throw new Error(`No journey level found in ${source.pathname}`);

await mkdir(target, { recursive: true });
for (const stale of await readdir(target)) {
    if (stale.endsWith('.json')) await rm(new URL(stale, target));
}

const headers: LevelHeader[] = [];
for (const name of names) {
    await copyFile(new URL(name, source), new URL(name, target));
    headers.push(JSON.parse(await readFile(new URL(name, source), 'utf8')) as LevelHeader);
}
headers.sort((a, b) => a.difficulty - b.difficulty || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
await writeFile(new URL('index.json', target), `${JSON.stringify({ levels: headers.map(level => level.id) }, null, 2)}\n`);
