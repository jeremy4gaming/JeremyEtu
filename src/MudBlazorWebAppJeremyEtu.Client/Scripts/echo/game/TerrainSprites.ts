// Platforms drawn as pre-rendered pictures (Blender): left cap + seamless mid tiles + right
// cap, per kind (ground / ledge / plank). Collision is untouched: the picture's walking
// line is placed exactly on the platform top. Manifest: img/echo/<theme>/terrain.json.
import * as THREE from 'three/webgpu';
import { trackAll } from './Loading.ts';
import { required } from '../../shared/required.ts';

const BASE = new URL(/* @vite-ignore */ '/img/echo/', import.meta.url);
const loader = new THREE.TextureLoader();

export interface TerrainPiece {
    file: string;
    width: number;
    height: number;
    top: number;
    anchor: number;
}
export interface SkinTile {
    texture: THREE.Texture;
    width: number;
    height: number;
    top: number;
}
export interface TerrainKind {
    capL?: TerrainPiece;
    capR?: TerrainPiece;
    mid?: TerrainPiece[];
}
interface TerrainManifest {
    ground?: TerrainKind;
    ledge?: TerrainKind;
    plank?: TerrainKind;
}
export interface TerrainData {
    manifest: TerrainManifest;
    textures: Map<string, THREE.Texture>;
}
export type TerrainKindName = 'ground' | 'ledge' | 'plank';

const manifests = new Map<string, Promise<TerrainManifest | null>>();

const terrainUrl = (folder: string, file: string) => new URL(`${folder}/${file}`, BASE).href;

async function fetchTerrainManifest(folder: string): Promise<TerrainManifest | null> {
    try {
        const response = await fetch(terrainUrl(folder, 'terrain.json'), { cache: 'no-cache' });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
}

function loadTerrainManifest(folder: string) {
    let manifest = manifests.get(folder);
    if (!manifest) {
        manifest = fetchTerrainManifest(folder);
        manifests.set(folder, manifest);
    }
    return manifest;
}

const files = (manifest: TerrainManifest) => {
    const set = new Set<string>();
    for (const kind of ['ground', 'ledge', 'plank'] as TerrainKindName[]) {
        const entry = manifest[kind];
        if (!entry) continue;
        for (const piece of entry.mid ?? []) set.add(piece.file);
        if (entry.capL) set.add(entry.capL.file);
        if (entry.capR) set.add(entry.capR.file);
    }
    return [...set];
};

export async function loadTerrain(
    folder: string,
    { anisotropy = 4, onProgress = () => {} }: { anisotropy?: number; onProgress?: (fraction: number) => void } = {}
): Promise<TerrainData | null> {
    const manifest = await loadTerrainManifest(folder);
    if (!manifest) {
        onProgress(1);
        return null;
    }
    try {
        const textures = new Map<string, THREE.Texture>();
        await trackAll(
            files(manifest).map(
                (file) =>
                    new Promise<void>((resolve, reject) =>
                        loader.load(
                            terrainUrl(folder, file),
                            (texture) => {
                                texture.colorSpace = THREE.SRGBColorSpace;
                                texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
                                texture.anisotropy = anisotropy;
                                textures.set(file, texture);
                                resolve();
                            },
                            undefined,
                            reject
                        )
                    )
            ),
            onProgress
        );
        return { manifest, textures };
    } catch {
        return null;
    }
}

const hash = (text: string) => {
    let value = 2166136261;
    for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 16777619);
    return value >>> 0;
};

type Quad = (piece: TerrainPiece, x: number, widthMetres: number, u0?: number, u1?: number) => THREE.Mesh;

// Les plateformes de type planche, rebord à sens unique ou sol ont chacune leur jeu d'images.
const kindOf = (platform: { kind?: string; oneWay?: boolean }): TerrainKindName =>
    platform.kind === 'plank' ? 'plank' : platform.oneWay || platform.kind === 'ledge' ? 'ledge' : 'ground';

// A platform shorter than its two caps: each cap is cropped at the middle.
function cropCaps(group: THREE.Group, quad: Quad, { capL, capR }: TerrainKind, half: number) {
    if (capL) {
        const visible = Math.min(capL.width, half + capL.anchor);
        group.add(quad(capL, -half - capL.anchor, visible, 0, visible / capL.width));
    }
    if (capR) {
        const visible = Math.min(capR.width, half + capR.anchor);
        group.add(quad(capR, half + capR.anchor - visible, visible, 1 - visible / capR.width, 1));
    }
}

// Le milieu de la plateforme, pavé à partir de `start` dans l'ordre du manifeste ; la dernière tuile est coupée à la taille.
function tileRun(group: THREE.Group, quad: Quad, mids: TerrainPiece[], [from, to]: [number, number], start: number) {
    let cursor = from;
    let index = start;
    while (cursor < to - 1e-4) {
        const piece = required(mids[index % mids.length], 'mids[index]');
        const length = Math.min(piece.width, to - cursor);
        group.add(quad(piece, cursor, length, 0, length / piece.width));
        cursor += length;
        index += 1;
    }
}

// One shared plane + material per picture; a quad is a Mesh with a scale and a uv crop.
export function createTerrainSprites(data: TerrainData, { z = 2.0 }: { z?: number } = {}) {
    const { manifest, textures } = data;
    const geometries = new Set<THREE.PlaneGeometry>();
    const materials = new Map<string, THREE.MeshBasicMaterial>();
    const material = (file: string) => {
        let cached = materials.get(file);
        if (!cached) {
            cached = new THREE.MeshBasicMaterial({
                map: textures.get(file) ?? null,
                transparent: true,
                depthWrite: false,
                toneMapped: false,
            });
            materials.set(file, cached);
        }
        return cached;
    };
    // A plane whose uv is cropped to [u0, u1] horizontally so a partial tile never stretches.
    const quad: Quad = (piece, x, widthMetres, u0 = 0, u1 = 1) => {
        const geometry = new THREE.PlaneGeometry(1, 1);
        const uv = required(geometry.attributes['uv'], 'uv attribute');
        for (let index = 0; index < uv.count; index++) uv.setX(index, uv.getX(index) === 0 ? u0 : u1);
        geometries.add(geometry);
        const mesh = new THREE.Mesh(geometry, material(piece.file));
        mesh.scale.set(widthMetres, piece.height, 1);
        mesh.position.set(x + widthMetres / 2, piece.top - piece.height / 2, z);
        mesh.renderOrder = -20;
        return mesh;
    };
    return {
        has: (kind: TerrainKindName) => !!manifest[kind]?.mid?.length,
        // La tuile de sol du milieu (peinte, périodique) : la peau du terrain la plaque le long de ses collines.
        groundTile(): SkinTile | null {
            const piece = manifest.ground?.mid?.[0];
            const texture = piece ? textures.get(piece.file) : undefined;
            return piece && texture ? { texture, width: piece.width, height: piece.height, top: piece.top } : null;
        },
        // Pivot at the top centre of the platform; children hang below it.
        platformMesh(platform: { kind?: string; oneWay?: boolean; id?: string | number; x: number; w: number }) {
            const kind = kindOf(platform);
            const set = manifest[kind] ?? manifest.ground ?? {};
            const group = new THREE.Group();
            group.name = `terrain-${platform.id ?? kind}`;
            const half = platform.w / 2;
            const { capL, capR } = set;
            const mids = set.mid ?? [];
            const leftEdge = capL ? -half - capL.anchor + capL.width : -half;
            const rightEdge = capR ? half + capR.anchor - capR.width : half;
            const room = rightEdge - leftEdge;
            if (room < 0.05) {
                cropCaps(group, quad, set, half);
                return group;
            }
            if (capL) group.add(quad(capL, -half - capL.anchor, capL.width));
            if (capR) group.add(quad(capR, half + capR.anchor - capR.width, capR.width));
            tileRun(group, quad, mids, [leftEdge, rightEdge], hash(String(platform.id ?? platform.x)) % mids.length);
            return group;
        },
        // The cached pictures stay loaded for the next level of the same theme; only per-level objects are freed.
        dispose() {
            for (const geometry of geometries) geometry.dispose();
            for (const mat of materials.values()) mat.dispose();
        },
    };
}
