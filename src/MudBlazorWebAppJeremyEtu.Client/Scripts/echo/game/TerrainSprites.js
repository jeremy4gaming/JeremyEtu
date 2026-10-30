// @ts-check
// Platforms drawn as pre-rendered pictures (Blender): left cap + seamless mid tiles + right
// cap, per kind (ground / ledge / plank). Collision is untouched: the picture's walking
// line is placed exactly on the platform top. Manifest: img/echo/<theme>/terrain.json.
import * as THREE from 'three';
import { trackAll } from './Loading.js';

const BASE = new URL(/* @vite-ignore */ '/img/echo/', import.meta.url);
const loader = new THREE.TextureLoader();

/** @typedef {{ file: string, width: number, height: number, top: number, anchor: number }} TerrainPiece */
/** @typedef {{ capL?: TerrainPiece, capR?: TerrainPiece, mid?: TerrainPiece[] }} TerrainKind */
/** @typedef {{ ground?: TerrainKind, ledge?: TerrainKind, plank?: TerrainKind }} TerrainManifest */
/** @typedef {{ manifest: TerrainManifest, textures: Map<string, THREE.Texture> }} TerrainData */
/** @typedef {'ground' | 'ledge' | 'plank'} TerrainKindName */

/** @type {Map<string, Promise<TerrainManifest | null>>} */
const manifests = new Map();

/**
 * @param {string} folder
 * @param {string} file
 */
export const terrainUrl = (folder, file) => new URL(`${folder}/${file}`, BASE).href;

/** @param {string} folder */
export async function loadTerrainManifest(folder) {
    if (!manifests.has(folder)) manifests.set(folder, fetch(terrainUrl(folder, 'terrain.json'), { cache: 'no-cache' }).then(response => (response.ok ? response.json() : null)).catch(() => null));
    return /** @type {Promise<TerrainManifest | null>} */ (manifests.get(folder));
}

/** @param {TerrainManifest} manifest */
const files = manifest => {
    /** @type {Set<string>} */
    const set = new Set();
    for (const kind of /** @type {TerrainKindName[]} */ (['ground', 'ledge', 'plank'])) {
        const entry = manifest[kind]; if (!entry) continue;
        for (const piece of entry.mid ?? []) set.add(piece.file);
        if (entry.capL) set.add(entry.capL.file); if (entry.capR) set.add(entry.capR.file);
    }
    return [...set];
};

/**
 * @param {string} folder
 * @param {{ anisotropy?: number, onProgress?: (fraction: number) => void }} [options]
 * @returns {Promise<TerrainData | null>}
 */
export async function loadTerrain(folder, { anisotropy = 4, onProgress = () => {} } = {}) {
    const manifest = await loadTerrainManifest(folder);
    if (!manifest) { onProgress(1); return null; }
    try {
        /** @type {Map<string, THREE.Texture>} */
        const textures = new Map();
        await trackAll(files(manifest).map(file => new Promise(/** @type {(resolve: (value?: void) => void, reject: (reason?: unknown) => void) => void} */ ((resolve, reject) => loader.load(terrainUrl(folder, file), texture => {
            texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping; texture.anisotropy = anisotropy; textures.set(file, texture); resolve();
        }, undefined, reject)))), onProgress);
        return { manifest, textures };
    } catch { return null; }
}

/** @param {string} text */
const hash = text => { let value = 2166136261; for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 16777619); return value >>> 0; };

// One shared plane + material per picture; a quad is a Mesh with a scale and a uv crop.
/**
 * @param {TerrainData} data
 * @param {{ z?: number }} [options]
 */
export function createTerrainSprites(data, { z = 2.0 } = {}) {
    const { manifest, textures } = data;
    /** @type {Set<THREE.PlaneGeometry>} */
    const geometries = new Set();
    /** @type {Map<string, THREE.MeshBasicMaterial>} */
    const materials = new Map();
    /** @param {string} file */
    const material = file => {
        if (!materials.has(file)) materials.set(file, new THREE.MeshBasicMaterial({ map: textures.get(file), transparent: true, depthWrite: false, toneMapped: false }));
        return /** @type {THREE.MeshBasicMaterial} */ (materials.get(file));
    };
    // A plane whose uv is cropped to [u0, u1] horizontally so a partial tile never stretches.
    /**
     * @param {TerrainPiece} piece
     * @param {number} x
     * @param {number} widthMetres
     * @param {number} [u0]
     * @param {number} [u1]
     */
    const quad = (piece, x, widthMetres, u0 = 0, u1 = 1) => {
        const geometry = new THREE.PlaneGeometry(1, 1);
        const uv = geometry.attributes.uv; for (let index = 0; index < uv.count; index++) uv.setX(index, uv.getX(index) === 0 ? u0 : u1);
        geometries.add(geometry);
        const mesh = new THREE.Mesh(geometry, material(piece.file));
        mesh.scale.set(widthMetres, piece.height, 1);
        mesh.position.set(x + widthMetres / 2, piece.top - piece.height / 2, z);
        mesh.renderOrder = -20;
        return mesh;
    };
    return {
        /** @param {TerrainKindName} kind */
        has: kind => !!manifest[kind]?.mid?.length,
        // Pivot at the top centre of the platform; children hang below it.
        /** @param {{ kind?: string, oneWay?: boolean, id?: string | number, x: number, w: number }} platform */
        platformMesh(platform) {
            const kind = platform.kind === 'plank' ? 'plank' : platform.oneWay || platform.kind === 'ledge' ? 'ledge' : 'ground';
            const set = manifest[kind] ?? manifest.ground ?? {}; const group = new THREE.Group(); group.name = `terrain-${platform.id ?? kind}`;
            const half = platform.w / 2; const { capL, capR } = set; const mids = set.mid ?? [];
            const leftEdge = capL ? -half - capL.anchor + capL.width : -half;
            const rightEdge = capR ? half + capR.anchor - capR.width : half;
            const room = rightEdge - leftEdge;
            if (room < 0.05) {
                // A platform shorter than its two caps: each cap is cropped at the middle.
                if (capL) { const visible = Math.min(capL.width, half + capL.anchor); group.add(quad(capL, -half - capL.anchor, visible, 0, visible / capL.width)); }
                if (capR) { const visible = Math.min(capR.width, half + capR.anchor); group.add(quad(capR, half + capR.anchor - visible, visible, 1 - visible / capR.width, 1)); }
                return group;
            }
            if (capL) group.add(quad(capL, -half - capL.anchor, capL.width));
            if (capR) group.add(quad(capR, half + capR.anchor - capR.width, capR.width));
            let cursor = leftEdge; let index = hash(String(platform.id ?? platform.x)) % mids.length;
            while (cursor < rightEdge - 1e-4) {
                const piece = mids[index % mids.length]; const length = Math.min(piece.width, rightEdge - cursor);
                group.add(quad(piece, cursor, length, 0, length / piece.width)); cursor += length; index += 1;
            }
            return group;
        },
        // The cached pictures stay loaded for the next level of the same theme; only per-level objects are freed.
        dispose() { for (const geometry of geometries) geometry.dispose(); for (const mat of materials.values()) mat.dispose(); }
    };
}
