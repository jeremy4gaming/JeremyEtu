// Chargement des modèles de la bibliothèque (AssetCatalog.ts) pour Props.ts : la géométrie de chaque niveau de
// détail (`lod<n>.glb`, meshopt, sans texture) et les textures de chaque matière au palier de qualité (KTX2 4K / 2K /
// 1K, repli sur le palier inférieur, puis sur le JPG 1K). Les textures d'une matière se remplacent ensemble quand le
// palier change ; les anciennes sont rendues au module commun, qui libère leur mémoire GPU.

import * as THREE from 'three/webgpu';
import { modelById, modelLodPath, modelTexturePath, texturePath, type PbrMap, type Tier } from './AssetCatalog.ts';
import { loadGltf, loadTexture, releaseGltf, releaseTexture, resolveTier, siteUrl } from './Assets.ts';

/** Une pièce d'un modèle : sa géométrie à chaque niveau de détail et sa matière d'origine (réglages seuls). */
export interface Piece {
    lods: THREE.BufferGeometry[];
    source: THREE.MeshStandardMaterial;
    bottom: number;
    height: number;
}

/** Noms de base des textures d'une matière (écrits par tools/echo2-assets/models.ts). */
interface Maps {
    diff?: { name: string; ext: string };
    nor?: { name: string; ext: string };
    arm?: { name: string; ext: string };
    /** Pièce générée : une texture PBR du catalogue (couleur, normales, rugosité). */
    pbr?: string;
}

const lodUrl = (id: string, lod: number) => siteUrl(modelLodPath(id, lod));

function meshesOf(scene: THREE.Object3D): THREE.Mesh[] {
    const list: THREE.Mesh[] = [];
    scene.traverse((o) => {
        if (o instanceof THREE.Mesh) list.push(o);
    });
    return list;
}

/** Les pièces d'un modèle, tous niveaux de détail chargés (même ordre de pièces d'un niveau à l'autre). */
export async function loadModelPieces(id: string): Promise<Piece[]> {
    const count = modelById(id)?.lods.length ?? 1;
    const scenes = await Promise.all(
        Array.from({ length: count }, async (_, lod) => meshesOf((await loadGltf(lodUrl(id, lod))).scene))
    );
    return scenes[0]!.map((mesh, i) => {
        const geometry = mesh.geometry as THREE.BufferGeometry;
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        const lods = scenes.map((meshes) => (meshes[i]?.geometry as THREE.BufferGeometry | undefined) ?? geometry);
        return {
            lods,
            source: mesh.material as THREE.MeshStandardMaterial,
            bottom: box.min.y,
            height: Math.max(1e-3, box.max.y - box.min.y),
        };
    });
}

export function releaseModel(id: string): void {
    const count = modelById(id)?.lods.length ?? 1;
    for (let lod = 0; lod < count; lod += 1) releaseGltf(lodUrl(id, lod));
}

/** Les textures d'une matière de modèle, au palier voulu. */
export interface ModelTextures {
    map: THREE.Texture | null;
    normal: THREE.Texture | null;
    arm: THREE.Texture | null;
    /** Rugosité seule (textures du catalogue), à défaut d'ARM. */
    rough: THREE.Texture | null;
    urls: string[];
}

async function oneTexture(id: string, entry: { name: string; ext: string }, srgb: boolean, tier: Tier) {
    const found = await resolveTier((t) => modelTexturePath(id, entry.name, t), tier);
    if (found) {
        try {
            return { url: found.url, texture: await loadTexture(found.url, srgb) };
        } catch (e) {
            releaseTexture(found.url);
            console.warn(`Echo v2 : texture de modèle illisible (${found.url}), repli`, e);
        }
    }
    const fallback = siteUrl(modelTexturePath(id, entry.name, '1k', entry.ext));
    const texture = await loadTexture(fallback, srgb);
    texture.flipY = false; // convention glTF
    return { url: fallback, texture };
}

/** Une carte d'une texture PBR du catalogue (pièces générées). */
async function catalogTexture(pbr: string, map: PbrMap, srgb: boolean, tier: Tier) {
    const found = await resolveTier((t) => texturePath(pbr, map, t), tier);
    if (!found) throw new Error(`texture ${pbr} absente de la bibliothèque`);
    return { url: found.url, texture: await loadTexture(found.url, srgb) };
}

/** Charge les textures d'une matière (selon `extras.echo2` du glTF) ; `null` pour une carte absente. */
export async function loadModelTextures(id: string, source: THREE.Material, tier: Tier): Promise<ModelTextures> {
    const maps = (source.userData['echo2'] ?? {}) as Maps;
    if (maps.pbr) {
        const [map, normal, rough] = await Promise.all(
            (['diff', 'nor', 'rough'] as const).map((m) => catalogTexture(maps.pbr!, m, m === 'diff', tier))
        );
        for (const t of [map!, normal!, rough!]) t.texture.anisotropy = 16;
        return {
            map: map!.texture,
            normal: normal!.texture,
            arm: null,
            rough: rough!.texture,
            urls: [map!, normal!, rough!].map((x) => x.url),
        };
    }
    const get = (entry: Maps['diff'], srgb: boolean) => (entry ? oneTexture(id, entry, srgb, tier) : null);
    const [map, normal, arm] = await Promise.all([get(maps.diff, true), get(maps.nor, false), get(maps.arm, false)]);
    const urls = [map, normal, arm].filter((x) => !!x).map((x) => x.url);
    for (const t of [map, normal, arm]) if (t) t.texture.anisotropy = 16;
    return { map: map?.texture ?? null, normal: normal?.texture ?? null, arm: arm?.texture ?? null, rough: null, urls };
}

/** Pose des textures sur une matière (ARM : occlusion en rouge, rugosité en vert, métal en bleu). */
export function applyModelTextures(m: THREE.MeshStandardNodeMaterial, t: ModelTextures): void {
    m.map = t.map;
    m.normalMap = t.normal;
    m.roughnessMap = t.arm ?? t.rough;
    m.metalnessMap = t.arm;
    m.aoMap = t.arm;
}
