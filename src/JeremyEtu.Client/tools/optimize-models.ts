// Re-encodes the PNG textures embedded in the Journey GLB models as WebP (EXT_texture_webp,
// supported natively by three's GLTFLoader). Geometry is left untouched on purpose: the runtime
// bakes and reads vertex attributes, so Meshopt/Draco quantization is not applied.
// Usage: node tools/optimize-models.ts [file.glb ...]   (defaults to every Scripts/journey/models/*.glb)
import { execFileSync } from 'node:child_process';
import { readdirSync, renameSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CLI = '@gltf-transform/cli@4.5.1';
const directory = fileURLToPath(new URL('../Scripts/journey/models/', import.meta.url));
const files =
    process.argv.length > 2
        ? process.argv.slice(2)
        : readdirSync(directory)
              .filter((name) => name.endsWith('.glb'))
              .map((name) => directory + name);

for (const file of files) {
    const before = statSync(file).size;
    const output = `${file}.tmp.glb`;
    execFileSync('npx', ['--yes', CLI, 'webp', file, output, '--quality', '90'], { stdio: 'ignore' });
    if (statSync(output).size < before) renameSync(output, file);
    console.log(`${file}: ${(before / 1024).toFixed(0)} KB -> ${(statSync(file).size / 1024).toFixed(0)} KB`);
}
