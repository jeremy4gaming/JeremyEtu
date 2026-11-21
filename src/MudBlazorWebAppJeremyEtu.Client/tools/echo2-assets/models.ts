// Modèles de la bibliothèque d'Echo v2 : géométrie en niveaux de détail (LOD), textures par palier.
//   - la géométrie (glTF Poly Haven, identique à toutes les résolutions) est simplifiée par meshoptimizer :
//     LOD0 = la source jusqu'à 150 000 triangles, puis les plafonds du catalogue (`ModelAsset.lods`) ;
//     le feuillage en cartes (matière à transparence) est éclairci : on retire une part des cartes entières (îlots de
//     triangles) et on agrandit un peu celles qui restent, au lieu de les déformer ;
//   - chaque `lod<n>.glb` est sans texture (meshopt) ; ses matières gardent leurs réglages et,
//     dans `extras.echo2`, le nom de base de leurs textures (couleur, normales, ARM), chargées au palier voulu.

import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Document, type Material, NodeIO, type Primitive, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, prune, reorder, simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { type ModelAsset, type Tier, modelLodPath, modelTexturePath } from '../../Scripts/echo2/AssetCatalog.ts';
import { encodeAll, type EncodeJob, type Role } from './encode.ts';
import { CACHE, RES, WWW, download, phFiles, pickGltf, type PhFiles } from './polyhaven.ts';
import { outRoot } from './split.ts';

/** Textures d'une matière, par nom de base (sans palier) et extension source. */
export interface MaterialMaps {
    diff?: { name: string; ext: string };
    nor?: { name: string; ext: string };
    arm?: { name: string; ext: string };
}

let io: NodeIO | null = null;

export async function gltfIO(): Promise<NodeIO> {
    if (io) return io;
    await MeshoptEncoder.ready;
    await MeshoptDecoder.ready;
    await MeshoptSimplifier.ready;
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
        'meshopt.encoder': MeshoptEncoder,
        'meshopt.decoder': MeshoptDecoder,
    });
    return io;
}

/** `textures/fern_02_diff_1k.jpg` → { name: 'fern_02_diff', ext: 'jpg' }. */
export function baseName(uri: string): { name: string; ext: string } {
    const file = uri.split('/').pop() ?? uri;
    const m = /^(.*?)_(?:1k|2k|4k|8k)\.(\w+)$/.exec(file);
    return m ? { name: m[1]!, ext: m[2]! } : { name: file.replace(/\.\w+$/, ''), ext: file.split('.').pop()! };
}

function mapsOf(m: Material): MaterialMaps {
    const maps: MaterialMaps = {};
    const of = (t: Texture | null) => (t?.getURI() ? baseName(t.getURI()) : undefined);
    const diff = of(m.getBaseColorTexture());
    const nor = of(m.getNormalTexture());
    const arm = of(m.getMetallicRoughnessTexture()) ?? of(m.getOcclusionTexture());
    if (diff) maps.diff = diff;
    if (nor) maps.nor = nor;
    if (arm) maps.arm = arm;
    return maps;
}

/** Retire les textures du document ; leurs noms vont dans les `extras` de chaque matière. */
function stripTextures(doc: Document): Map<string, { ext: string; role: Role }> {
    const names = new Map<string, { ext: string; role: Role }>();
    for (const m of doc.getRoot().listMaterials()) {
        const maps = mapsOf(m);
        const before = (m.getExtras()['echo2'] ?? {}) as Record<string, unknown>;
        m.setExtras({ ...m.getExtras(), echo2: { ...before, ...maps } });
        if (maps.diff) names.set(maps.diff.name, { ext: maps.diff.ext, role: 'color' });
        if (maps.nor) names.set(maps.nor.name, { ext: maps.nor.ext, role: 'normal' });
        if (maps.arm) names.set(maps.arm.name, { ext: maps.arm.ext, role: 'arm' });
        m.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null);
        m.setEmissiveTexture(null);
    }
    for (const t of doc.getRoot().listTextures()) t.dispose();
    return names;
}

const triangles = (p: Primitive) => (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3;

export function countTriangles(doc: Document): number {
    let n = 0;
    for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) n += triangles(p);
    return n;
}

const isFoliage = (p: Primitive) => (p.getMaterial()?.getAlphaMode() ?? 'OPAQUE') !== 'OPAQUE';

/** Hachage déterministe d'un entier dans [0, 1). */
export function hash01(i: number): number {
    let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

/**
 * Éclaircit un feuillage en cartes : garde une part `keep` des îlots de triangles (cartes ou bouquets de cartes),
 * agrandit chacun autour de son centre de 1/√keep (borné à 1,6) pour garder la masse. Renvoie `false` si la pièce
 * n'est pas faite de cartes séparées (moins de 40 îlots) : la simplification classique s'applique alors.
 */
export function thinCards(p: Primitive, keep: number): boolean {
    const indices = p.getIndices();
    const position = p.getAttribute('POSITION');
    if (!indices || !position) return false;
    const idx = indices.getArray()!;
    const pos = position.getArray()!;
    const n = position.getCount();
    const parent = new Int32Array(n).map((_, i) => i);
    const find = (a: number) => {
        while (parent[a] !== a) a = parent[a] = parent[parent[a]!]!;
        return a;
    };
    for (let t = 0; t < idx.length; t += 3) {
        const a = find(idx[t]!);
        parent[find(idx[t + 1]!)] = a;
        parent[find(idx[t + 2]!)] = a;
    }
    const roots = new Set<number>();
    for (let v = 0; v < n; v += 1) roots.add(find(v));
    if (roots.size < 40) return false;
    const sum = new Float64Array(n * 4);
    for (let v = 0; v < n; v += 1) {
        const r = find(v) * 4;
        for (let k = 0; k < 3; k += 1) sum[r + k] = sum[r + k]! + pos[v * 3 + k]!;
        sum[r + 3] = sum[r + 3]! + 1;
    }
    const grow = Math.min(1.6, 1 / Math.sqrt(keep));
    for (let v = 0; v < n; v += 1) {
        const r = find(v);
        if (hash01(r) >= keep) continue;
        const c = r * 4;
        for (let k = 0; k < 3; k += 1) {
            const mid = sum[c + k]! / sum[c + 3]!;
            pos[v * 3 + k] = mid + (pos[v * 3 + k]! - mid) * grow;
        }
    }
    const kept: number[] = [];
    for (let t = 0; t < idx.length; t += 3)
        if (hash01(find(idx[t]!)) < keep) kept.push(idx[t]!, idx[t + 1]!, idx[t + 2]!);
    indices.setArray(n > 65535 ? new Uint32Array(kept) : new Uint16Array(kept));
    position.setArray(pos);
    return true;
}

/** Ramène le document sous `target` triangles (feuillage éclairci, le reste simplifié). */
async function reduce(doc: Document, target: number, error: number): Promise<void> {
    const total = countTriangles(doc);
    if (total <= target) return;
    const ratio = target / total;
    for (const mesh of doc.getRoot().listMeshes())
        for (const p of mesh.listPrimitives()) {
            if (isFoliage(p) && thinCards(p, Math.max(0.06, ratio))) {
                compactPrimitive(p);
                continue;
            }
            simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error, lockBorder: false });
        }
}

/** Source glTF 1K (géométrie et textures 1K) en cache ; renvoie son chemin et la liste des fichiers par palier. */
async function sources(m: ModelAsset): Promise<{ gltf: string; files: PhFiles }> {
    const files = await phFiles(m.id);
    const base = join(CACHE, 'models', m.id);
    const g1 = pickGltf(files, '1k');
    const gltf = join(base, '1k', `${m.id}.gltf`);
    await download(g1.url, gltf);
    for (const [rel, f] of Object.entries(g1.include ?? {})) await download(f.url, join(base, '1k', rel));
    return { gltf, files };
}

/**
 * Niveaux de détail d'un modèle à partir de sa source glTF : `lod<n>.glb` sans texture ; renvoie le compte rendu et
 * les textures nommées par ses matières.
 */
export async function buildLods(
    m: ModelAsset,
    gltf: string,
    force: boolean
): Promise<{ sizes: string[]; names: Map<string, { ext: string; role: Role }> }> {
    const reader = await gltfIO();
    const errors = [0.002, 0.01, 0.04];
    let names = new Map<string, { ext: string; role: Role }>();
    const sizes: string[] = [];
    for (let lod = 0; lod < m.lods.length; lod += 1) {
        const target = join(outRoot(m.core), modelLodPath(m.id, lod));
        const doc = await reader.read(gltf);
        names = stripTextures(doc);
        if (existsSync(target) && !force && statSync(target).mtimeMs >= statSync(gltf).mtimeMs) {
            sizes.push(`LOD${lod} =`);
            continue;
        }
        if (
            !doc
                .getRoot()
                .listMaterials()
                .some((x) => x.getAlphaMode() !== 'OPAQUE')
        )
            await doc.transform(weld());
        await reduce(doc, m.lods[lod]!, errors[lod] ?? 0.05);
        // Sans quantification préalable (elle ajouterait une transformation aux nœuds, que Props.ts ignore) : positions
        // en flottants, normales et UV compressées par les filtres meshopt.
        await doc.transform(prune({ keepAttributes: true }), dedup(), reorder({ encoder: MeshoptEncoder }));
        doc.createExtension(EXTMeshoptCompression)
            .setRequired(true)
            .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
        mkdirSync(join(target, '..'), { recursive: true });
        writeFileSync(target, await reader.writeBinary(doc));
        sizes.push(`LOD${lod} ${countTriangles(doc)} tri.`);
    }
    return { sizes, names };
}

/** Télécharge, réduit en LOD et encode les textures d'un modèle du catalogue. */
export async function buildModel(
    m: ModelAsset,
    tiers: readonly Tier[],
    parallel: number,
    force: boolean
): Promise<void> {
    const { gltf, files } = await sources(m);
    const { sizes, names } = await buildLods(m, gltf, force);
    const jobs: EncodeJob[] = [];
    for (const tier of tiers) {
        const include = pickGltf(files, RES[tier]!).include ?? {};
        for (const [name, { ext, role }] of names) {
            const file = `textures/${name}_${RES[tier]}.${ext}`;
            const source = join(CACHE, 'models', m.id, tier, file);
            const target = join(outRoot(m.core), modelTexturePath(m.id, name, tier));
            const fallback = join(WWW, modelTexturePath(m.id, name, tier, ext));
            const needFallback = tier === '1k' && m.core;
            // Déjà encodée : la source brute n'est pas retéléchargée (le cache des sources peut être vidé).
            if (!force && existsSync(target) && !existsSync(source) && (!needFallback || existsSync(fallback)))
                continue;
            const entry = include[file];
            if (!entry) continue;
            await download(entry.url, source);
            jobs.push({ source, target, role, tier, flip: false });
            if (needFallback) {
                mkdirSync(join(fallback, '..'), { recursive: true });
                copyFileSync(source, fallback);
            }
        }
    }
    await encodeAll(jobs, parallel, force);
    console.log(`modèle ${m.id} : ${sizes.join(', ')} ; ${names.size} textures × ${tiers.length} paliers`);
}
