// Platforms drawn as pre-rendered pictures (Blender): left cap + seamless mid tiles + right
// cap, per kind (ground / ledge / plank). Collision is untouched: the picture's walking
// line is placed exactly on the platform top. Manifest: img/journey-next/<theme>/terrain.json.
import * as THREE from 'three';
import { trackAll } from './Loading.js';

const BASE = new URL('../../../img/journey-next/', import.meta.url);
const loader = new THREE.TextureLoader();
const manifests = new Map();

export const terrainUrl = (folder, file) => new URL(`${folder}/${file}`, BASE).href;

export async function loadTerrainManifest(folder) {
    if (!manifests.has(folder)) manifests.set(folder, fetch(terrainUrl(folder, 'terrain.json'), { cache: 'no-cache' }).then(response => (response.ok ? response.json() : null)).catch(() => null));
    return manifests.get(folder);
}

const files = manifest => {
    const set = new Set();
    for (const kind of ['ground', 'ledge', 'plank']) {
        const entry = manifest[kind]; if (!entry) continue;
        for (const piece of entry.mid ?? []) set.add(piece.file);
        if (entry.capL) set.add(entry.capL.file); if (entry.capR) set.add(entry.capR.file);
    }
    return [...set];
};

export async function loadTerrain(folder, { anisotropy = 4, onProgress = () => {} } = {}) {
    const manifest = await loadTerrainManifest(folder);
    if (!manifest) { onProgress(1); return null; }
    try {
        const textures = new Map();
        await trackAll(files(manifest).map(file => new Promise((resolve, reject) => loader.load(terrainUrl(folder, file), texture => {
            texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping; texture.anisotropy = anisotropy; textures.set(file, texture); resolve();
        }, undefined, reject))), onProgress);
        return { manifest, textures };
    } catch { return null; }
}

const hash = text => { let value = 2166136261; for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 16777619); return value >>> 0; };

// One shared plane + material per picture; a quad is a Mesh with a scale and a uv crop.
export function createTerrainSprites(data, { z = 2.0 } = {}) {
    const { manifest, textures } = data;
    const geometries = new Set(); const materials = new Map();
    const material = file => {
        if (!materials.has(file)) materials.set(file, new THREE.MeshBasicMaterial({ map: textures.get(file), transparent: true, depthWrite: false, toneMapped: false }));
        return materials.get(file);
    };
    // A plane whose uv is cropped to [u0, u1] horizontally so a partial tile never stretches.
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
        has: kind => !!manifest[kind]?.mid?.length,
        // Pivot at the top centre of the platform; children hang below it.
        platformMesh(platform) {
            const kind = platform.kind === 'plank' ? 'plank' : platform.oneWay || platform.kind === 'ledge' ? 'ledge' : 'ground';
            const set = manifest[kind] ?? manifest.ground; const group = new THREE.Group(); group.name = `terrain-${platform.id ?? kind}`;
            const half = platform.w / 2; const { capL, capR } = set; const mids = set.mid;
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
