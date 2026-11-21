// Compression des ressources d'Echo v2 (Node seul, sans binaire système : encodeurs en WebAssembly).
// (Le décor Poly Haven a sa propre chaîne par paliers : tools/echo2_assets.ts. Restent ici Brin et le Ronceur.)
//   - modèles glTF : géométrie et animations compressées par meshopt (EXT_meshopt_compression), textures intégrées
//     passées en KTX2 (KHR_texture_basisu) ; écrits en `<nom>.opt.glb` à côté de l'original. Décor et Ronceur :
//     méthode « filtre » (positions en flottants, normales octaédriques sur 8 bits). Brin (models/echo2) : sans perte,
//     car la cape et la feuille-chapeau sont déformées par le processeur, qui recalcule leurs normales ;
//   - textures PBR (JPG) : `<fichier>.ktx2` à côté de l'original. Couleur et rugosité en ETC1S (léger), normales en
//     UASTC + Zstandard (fidèle) ; retournées verticalement comme le fait le chargeur d'images ;
//   - la liste `wwwroot/assets/echo2/compressed.json` (original → compressé) que lit Scripts/echo2/Assets.ts ;
//   - le transcodeur Basis de Three.js copié dans `wwwroot/assets/echo2/basis/`.
// Les fichiers déjà à jour sont sautés (`--force` pour tout refaire).
// Usage : node tools/compress_assets.mjs [--force] [--all-models]
//   --all-models : aussi tous les modèles de wwwroot/models/ (par défaut, ceux qu'utilise Echo v2).

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, reorder } from '@gltf-transform/functions';
import jpeg from 'jpeg-js';
import { encodeToKTX2 } from 'ktx2-encoder';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { PNG } from 'pngjs';

const WWW = fileURLToPath(new URL('../wwwroot/', import.meta.url));
const THREE_BASIS = fileURLToPath(new URL('../node_modules/three/examples/jsm/libs/basis/', import.meta.url));
const MANIFEST = join(WWW, 'assets/echo2/compressed.json');
const force = process.argv.includes('--force');
const allModels = process.argv.includes('--all-models');

/** Fichiers d'un dossier (récursif) qui passent le filtre. */
function walk(dir, keep) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const path = join(dir, e.name);
        if (e.isDirectory()) return walk(path, keep);
        return keep(path) ? [path] : [];
    });
}

const isSource = (p) => !p.endsWith('.opt.glb');
/** Modèles déformés par le processeur (normales recalculées) : leurs attributs restent en flottants. */
const lossless = (p) => p.includes('/models/echo2/');
const models = [
    ...(allModels
        ? walk(join(WWW, 'models'), (p) => p.endsWith('.glb') && isSource(p))
        : [
              ...walk(join(WWW, 'models/echo2'), (p) => p.endsWith('.glb') && isSource(p)),
              join(WWW, 'models/echo/ronceur.glb'),
          ]),
];
// Textures et modèles du décor : bibliothèque par paliers, produite par tools/echo2_assets.ts.
const textures = [];

/** Image JPG ou PNG en pixels RGBA (l'encodeur Basis en a besoin sous Node). */
async function imageDecoder(buffer) {
    if (buffer[0] === 0x89 && buffer[1] === 0x50) {
        const png = PNG.sync.read(Buffer.from(buffer));
        return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
    }
    const img = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
    return { width: img.width, height: img.height, data: img.data };
}

/** Réglages Basis selon le rôle de la texture. */
function encodeOptions(role, flip) {
    const common = { generateMipmap: true, isYFlip: flip, imageDecoder, enableDebug: false };
    if (role === 'normal')
        return {
            ...common,
            isUASTC: true,
            isNormalMap: true,
            isPerceptual: false,
            isSetKTX2SRGBTransferFunc: false,
            needSupercompression: true,
            enableRDO: true,
            rdoQualityLevel: 1,
            uastcLDRQualityLevel: 2,
        };
    const srgb = role === 'color';
    return {
        ...common,
        isUASTC: false,
        isPerceptual: srgb,
        isSetKTX2SRGBTransferFunc: srgb,
        qualityLevel: 200,
        compressionLevel: 2,
    };
}

/** L'encodeur Basis écrit son journal sur la sortie standard : on le fait taire pendant l'encodage. */
async function quietly(task) {
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = () => true;
    try {
        return await task();
    } finally {
        process.stdout.write = write;
    }
}

const encode = (bytes, role, flip) => quietly(() => encodeToKTX2(new Uint8Array(bytes), encodeOptions(role, flip)));

const upToDate = (source, target) =>
    !force && existsSync(target) && statSync(target).mtimeMs >= statSync(source).mtimeMs;

/** Rôle de chaque texture d'un glTF : normales, couleur (sRGB) ou donnée linéaire. */
function textureRoles(document) {
    const roles = new Map();
    const mark = (texture, role) => {
        if (!texture) return;
        const before = roles.get(texture);
        if (before === 'normal' || (before === 'color' && role === 'data')) return;
        roles.set(texture, role);
    };
    for (const m of document.getRoot().listMaterials()) {
        mark(m.getNormalTexture(), 'normal');
        mark(m.getBaseColorTexture(), 'color');
        mark(m.getEmissiveTexture(), 'color');
        mark(m.getMetallicRoughnessTexture(), 'data');
        mark(m.getOcclusionTexture(), 'data');
    }
    return roles;
}

async function compressModel(io, source) {
    const target = source.replace(/\.(gltf|glb)$/, '.opt.glb');
    if (upToDate(source, target)) return { source, target, skipped: true };
    const document = await io.read(source);
    await document.transform(dedup(), reorder({ encoder: MeshoptEncoder }));
    let basis = false;
    for (const [texture, role] of textureRoles(document)) {
        const image = texture.getImage();
        if (!image || !/image\/(jpeg|png)/.test(texture.getMimeType())) continue;
        texture.setImage(await encode(image, role, false)).setMimeType('image/ktx2');
        if (texture.getURI()) texture.setURI(texture.getURI().replace(/\.\w+$/, '.ktx2'));
        basis = true;
    }
    if (basis) document.createExtension(KHRTextureBasisu).setRequired(true);
    document
        .createExtension(EXTMeshoptCompression)
        .setRequired(true)
        .setEncoderOptions({
            method: lossless(source)
                ? EXTMeshoptCompression.EncoderMethod.QUANTIZE // sans quantification préalable : sans perte
                : EXTMeshoptCompression.EncoderMethod.FILTER,
        });
    writeFileSync(target, await io.writeBinary(document));
    return { source, target };
}

async function compressTexture(source) {
    const target = source.replace(/\.jpg$/, '.ktx2');
    if (upToDate(source, target)) return { source, target, skipped: true };
    const role = source.endsWith('nor.jpg') ? 'normal' : source.endsWith('diff.jpg') ? 'color' : 'data';
    writeFileSync(target, await encode(readFileSync(source), role, true));
    return { source, target };
}

/** Taille d'un modèle avec ses fichiers annexes (.bin, textures) pour un .gltf. */
function diskSize(path) {
    if (!path.endsWith('.gltf')) return statSync(path).size;
    const json = JSON.parse(readFileSync(path, 'utf8'));
    const uris = [...(json.buffers ?? []), ...(json.images ?? [])].map((x) => x.uri).filter(Boolean);
    return uris.reduce((sum, uri) => sum + statSync(join(dirname(path), decodeURI(uri))).size, statSync(path).size);
}

/** Mémoire GPU d'une texture : RGBA8 + mips (4/3) pour l'image, ou 1 octet par pixel (BC7 / ASTC 4×4) + mips. */
function gpuBytes(path, compressed) {
    const { width, height } = compressed ? ktx2Size(path) : jpegSize(path);
    return Math.round(width * height * (compressed ? 1 : 4) * (4 / 3));
}

function ktx2Size(path) {
    const b = readFileSync(path);
    return { width: b.readUInt32LE(20), height: b.readUInt32LE(24) };
}

function jpegSize(path) {
    const b = readFileSync(path);
    for (let i = 2; i < b.length;) {
        const marker = b[i + 1];
        if (marker >= 0xc0 && marker <= 0xc2) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
        i += 2 + b.readUInt16BE(i + 2);
    }
    return { width: 0, height: 0 };
}

const mb = (n) => `${(n / 1048576).toFixed(2)} Mo`;

async function main() {
    await MeshoptEncoder.ready;
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
        'meshopt.encoder': MeshoptEncoder,
        'meshopt.decoder': MeshoptDecoder,
    });
    const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
    const totals = { before: 0, after: 0, gpuBefore: 0, gpuAfter: 0 };
    const record = ({ source, target, skipped }) => {
        manifest[relative(WWW, source)] = relative(WWW, target);
        const before = diskSize(source);
        const after = statSync(target).size;
        totals.before += before;
        totals.after += after;
        console.log(`${skipped ? '=' : '+'} ${relative(WWW, source)} : ${mb(before)} → ${mb(after)}`);
    };
    for (const source of models) {
        if (existsSync(source)) record(await compressModel(io, source));
    }
    for (const source of textures) {
        const result = await compressTexture(source);
        record(result);
        totals.gpuBefore += gpuBytes(source, false);
        totals.gpuAfter += gpuBytes(result.target, true);
    }
    writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 4)}\n`);
    const basis = join(WWW, 'assets/echo2/basis');
    mkdirSync(basis, { recursive: true });
    for (const file of ['basis_transcoder.js', 'basis_transcoder.wasm'])
        copyFileSync(join(THREE_BASIS, file), join(basis, file));
    console.log(`Disque : ${mb(totals.before)} → ${mb(totals.after)}`);
    console.log(`Mémoire GPU des textures PBR : ${mb(totals.gpuBefore)} → ${mb(totals.gpuAfter)}`);
}

await main();
