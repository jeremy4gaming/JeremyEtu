// Pre-rendered backdrop layers (Blender) shown on parallax planes.
// Manifest: wwwroot/img/journey-next/<theme>/backdrop.json (see tools/blender brief). Every
// layer image is horizontally seamless; one plane per layer follows the camera and the
// texture is scrolled instead, so any level length costs the same.
import * as THREE from 'three';
import { trackAll } from './Loading.js';

const BASE = new URL('../../../img/journey-next/', import.meta.url);
const loader = new THREE.TextureLoader();
const manifests = new Map();

export function backdropUrl(folder, file) { return new URL(`${folder}/${file}`, BASE).href; }

export async function loadBackdropManifest(folder) {
    if (!manifests.has(folder)) {
        manifests.set(folder, fetch(backdropUrl(folder, 'backdrop.json'), { cache: 'no-cache' }).then(response => (response.ok ? response.json() : null)).catch(() => null));
    }
    return manifests.get(folder);
}

function loadTexture(url, anisotropy) {
    return new Promise((resolve, reject) => loader.load(url, texture => {
        texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.ClampToEdgeWrapping; texture.anisotropy = anisotropy; resolve(texture);
    }, undefined, reject));
}

// Resolves to null when the theme has no backdrop yet, so the caller falls back to the mesh scenery.
export async function loadBackdrop(folder, { anisotropy = 4, onProgress = () => {} } = {}) {
    const manifest = await loadBackdropManifest(folder);
    if (!manifest?.layers?.length) { onProgress(1); return null; }
    try {
        const textures = await trackAll(manifest.layers.map(layer => loadTexture(backdropUrl(folder, layer.file), anisotropy)), onProgress);
        return { manifest, textures };
    } catch { return null; }
}

// Cloned so the shared, cached image is never disposed with one level; the GPU upload is shared by source.
function ownTexture(texture) { const copy = texture.clone(); copy.needsUpdate = true; return copy; }

export function createBackdrop(data) {
    const { manifest, textures } = data;
    const root = new THREE.Group(); root.name = 'Backdrop2D';
    const refY = manifest.refCameraY ?? 2.2;
    const layers = manifest.layers.map((spec, index) => {
        const height = spec.height ?? manifest.height; const period = spec.period ?? manifest.period;
        const material = new THREE.MeshBasicMaterial({
            map: ownTexture(textures[index]), transparent: !spec.opaque, depthWrite: false, depthTest: true, toneMapped: false,
            blending: spec.blend === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
        mesh.renderOrder = -100 + (spec.order ?? index); mesh.frustumCulled = false; mesh.position.z = spec.z ?? -30 + index;
        root.add(mesh);
        return { spec, mesh, material, height, period };
    });
    return {
        root, layers,
        update({ cameraX = 0, cameraY = refY, viewW = 28, reduced = false, time = 0 }) {
            for (const layer of layers) {
                const { spec, mesh, height, period } = layer; const width = viewW * 1.3;
                const map = mesh.material.map;
                map.repeat.x = width / period;
                const sway = reduced || !spec.drift ? 0 : time * spec.drift;
                map.offset.x = (cameraX * spec.parallax + sway - width / 2) / period;
                mesh.scale.set(width, height, 1);
                mesh.position.x = cameraX;
                mesh.position.y = (spec.yBottom ?? -10) + height / 2 + (1 - (spec.py ?? 0.5)) * (cameraY - refY);
            }
        },
        dispose() { for (const layer of layers) { layer.mesh.geometry.dispose(); layer.material.map?.dispose(); layer.material.dispose(); } root.parent?.remove(root); }
    };
}
