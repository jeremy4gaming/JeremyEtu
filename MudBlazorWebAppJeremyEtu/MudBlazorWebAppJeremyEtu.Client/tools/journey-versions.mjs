// Content-addressed cache busting for the Journey ES modules.
//
// Every relative import `…/Module.js?v=…` gets `v=<hash>` where the hash covers the
// module's own source (with version queries stripped) plus the hashes of everything
// it imports. Changing any module therefore changes the URL of every importer up to
// Journey.razor, and two importers can never load two copies of the same module.
//
//   node tools/journey-versions.mjs          rewrite files in place
//   node tools/journey-versions.mjs --check  exit 1 if anything is stale (used by tests)
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const client = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IMPORT = /(['"])(\.{1,2}\/[^'"?]+\.(?:js|mjs))\?v=([\w.-]+)\1/g;
const ENTRY_URL = '/Pages/Journey.razor.js';
const RAZOR = join(client, 'Pages/Journey.razor');
const RAZOR_IMPORT = /(["'])\.\/Pages\/Journey\.razor\.js\?v=([\w.-]+)\1/;

function urlToFile(url) {
    return url.startsWith('/Pages/') ? join(client, url) : join(client, 'wwwroot', url);
}

function sourceFiles() {
    const files = [join(client, 'Pages/Journey.razor.js')];
    const walk = dir => {
        for (const name of readdirSync(dir)) {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) walk(path);
            else if (name.endsWith('.js')) files.push(path);
        }
    };
    walk(join(client, 'wwwroot/js/journey'));
    return files;
}

function fileUrl(file) {
    const rel = relative(client, file).split('\\').join('/');
    return rel.startsWith('Pages/') ? `/${rel}` : `/${rel.replace(/^wwwroot\//, '')}`;
}

export function computeVersions() {
    const hashes = new Map();
    const visiting = new Set();
    const deepHash = file => {
        if (hashes.has(file)) return hashes.get(file);
        if (visiting.has(file)) throw new Error(`Import cycle through ${relative(client, file)}`);
        visiting.add(file);
        const source = readFileSync(file, 'utf8');
        const hash = createHash('sha256').update(source.replace(IMPORT, '$1$2$1'));
        const baseUrl = fileUrl(file);
        for (const match of source.matchAll(IMPORT)) {
            const target = urlToFile(posix.join(posix.dirname(baseUrl), match[2]));
            hash.update(`${match[2]}=${deepHash(target)}`);
        }
        visiting.delete(file);
        const value = hash.digest('hex').slice(0, 8);
        hashes.set(file, value);
        return value;
    };
    for (const file of sourceFiles()) deepHash(file);
    return hashes;
}

export function rewrite({ check = false } = {}) {
    const hashes = computeVersions();
    const stale = [];
    for (const file of sourceFiles()) {
        const source = readFileSync(file, 'utf8');
        const baseUrl = fileUrl(file);
        const next = source.replace(IMPORT, (all, quote, path) => {
            const target = urlToFile(posix.join(posix.dirname(baseUrl), path));
            return `${quote}${path}?v=${hashes.get(target)}${quote}`;
        });
        if (next !== source) {
            stale.push(relative(client, file));
            if (!check) writeFileSync(file, next);
        }
    }
    const razor = readFileSync(RAZOR, 'utf8');
    const entry = hashes.get(urlToFile(ENTRY_URL));
    const nextRazor = razor.replace(RAZOR_IMPORT, `$1./Pages/Journey.razor.js?v=${entry}$1`);
    if (nextRazor !== razor) {
        stale.push(relative(client, RAZOR));
        if (!check) writeFileSync(RAZOR, nextRazor);
    }
    return stale;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const check = process.argv.includes('--check');
    const stale = rewrite({ check });
    if (check && stale.length) {
        console.error(`Stale module versions in:\n  ${stale.join('\n  ')}\nRun: node tools/journey-versions.mjs`);
        process.exit(1);
    }
    console.log(stale.length ? `${check ? 'Stale' : 'Updated'}: ${stale.join(', ')}` : 'Module versions up to date.');
}
