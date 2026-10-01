// package.json is the only source of browser dependency versions. The generated
// map is embedded by the server and also used by the standalone WASM entry point.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const client = new URL('../', import.meta.url);
const indexPath = new URL('wwwroot/index.html', client);
const mapPath = new URL('wwwroot/importmap.json', client);
const importMapElement = /(<script type="importmap" id="browser-imports">)[\s\S]*?(<\/script>)/;

export function createImportMap() {
    const { dependencies } = JSON.parse(readFileSync(new URL('package.json', client), 'utf8'));
    for (const name of ['three', '@microsoft/signalr']) {
        if (!/^\d+\.\d+\.\d+$/.test(dependencies[name])) {
            throw new Error(`${name} must use an exact stable version, not a range or a preview.`);
        }
    }
    const three = `https://cdn.jsdelivr.net/npm/three@${dependencies.three}`;
    return {
        imports: {
            three: `${three}/build/three.module.js`,
            'three/webgpu': `${three}/build/three.webgpu.js`,
            'three/tsl': `${three}/build/three.tsl.js`,
            'three/addons/': `${three}/examples/jsm/`,
            '@microsoft/signalr': `https://cdn.jsdelivr.net/npm/@microsoft/signalr@${dependencies['@microsoft/signalr']}/+esm`
        }
    };
}

export function rewrite({ check = false } = {}) {
    const map = JSON.stringify(createImportMap(), null, 2);
    const index = readFileSync(indexPath, 'utf8');
    if (!importMapElement.test(index)) throw new Error('The standalone browser import map is missing.');
    const generatedIndex = index.replace(importMapElement, `$1\n${map.split('\n').map(line => `        ${line}`).join('\n')}\n    $2`);
    const generatedMap = `${map}\n`;
    const stale = [];
    let currentMap;
    try { currentMap = readFileSync(mapPath, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (currentMap !== generatedMap) {
        stale.push('wwwroot/importmap.json');
        if (!check) writeFileSync(mapPath, generatedMap);
    }
    if (index !== generatedIndex) {
        stale.push('wwwroot/index.html');
        if (!check) writeFileSync(indexPath, generatedIndex);
    }
    return stale;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const check = process.argv.includes('--check');
    const stale = rewrite({ check });
    if (check && stale.length) {
        console.error(`Stale browser dependency maps: ${stale.join(', ')}. Run npm run versions:browser.`);
        process.exitCode = 1;
    } else {
        console.log(stale.length ? `Updated: ${stale.join(', ')}` : 'Browser dependency maps up to date.');
    }
}
