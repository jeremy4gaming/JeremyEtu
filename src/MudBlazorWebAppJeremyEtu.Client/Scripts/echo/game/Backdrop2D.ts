// Pre-rendered backdrop layers (Blender) shown on parallax planes.
// Manifest: wwwroot/img/echo/<theme>/backdrop.json (see tools/blender brief). Every
// layer image is horizontally seamless; one plane per layer follows the camera and the
// texture is scrolled instead, so any level length costs the same.
import * as THREE from 'three/webgpu';
import { BACKDROP_HAZES, hazedTexture } from './TerrainSkinLook.ts';
import { trackAll } from './Loading.ts';
import { required } from '../../shared/required.ts';

interface BackdropLayerSpec {
    // sky, far, midfar, mid, near, light, fg (voir backdrop.json)
    name?: string;
    file: string;
    parallax: number;
    height?: number;
    period?: number;
    opaque?: boolean;
    blend?: string;
    order?: number;
    z?: number;
    drift?: number;
    yBottom?: number;
    py?: number;
}
type BackdropManifest = { layers: BackdropLayerSpec[]; height: number; period: number; refCameraY?: number };
export type BackdropData = { manifest: BackdropManifest; textures: THREE.Texture[] };

const BASE = new URL(/* @vite-ignore */ '/img/echo/', import.meta.url);
const loader = new THREE.TextureLoader();
const manifests = new Map<string, Promise<BackdropManifest | null>>();

function backdropUrl(folder: string, file: string) {
    return new URL(`${folder}/${file}`, BASE).href;
}

async function fetchBackdropManifest(folder: string): Promise<BackdropManifest | null> {
    try {
        const response = await fetch(backdropUrl(folder, 'backdrop.json'), { cache: 'no-cache' });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
}

function loadBackdropManifest(folder: string): Promise<BackdropManifest | null> {
    let manifest = manifests.get(folder);
    if (!manifest) {
        manifest = fetchBackdropManifest(folder);
        manifests.set(folder, manifest);
    }
    return manifest;
}

function loadTexture(url: string, anisotropy: number): Promise<THREE.Texture> {
    return new Promise((resolve, reject) =>
        loader.load(
            url,
            (texture) => {
                texture.colorSpace = THREE.SRGBColorSpace;
                texture.wrapS = THREE.RepeatWrapping;
                texture.wrapT = THREE.ClampToEdgeWrapping;
                texture.anisotropy = anisotropy;
                resolve(texture);
            },
            undefined,
            reject
        )
    );
}

// Resolves to null when the theme has no backdrop yet, so the caller falls back to the mesh scenery.
export async function loadBackdrop(
    folder: string,
    { anisotropy = 4, onProgress = () => {} }: { anisotropy?: number; onProgress?: (fraction: number) => void } = {}
): Promise<BackdropData | null> {
    const manifest = await loadBackdropManifest(folder);
    if (!manifest?.layers?.length) {
        onProgress(1);
        return null;
    }
    try {
        const textures = await trackAll(
            manifest.layers.map((layer) => loadTexture(backdropUrl(folder, layer.file), anisotropy)),
            onProgress
        );
        return { manifest, textures };
    } catch {
        return null;
    }
}

// Cloned so the shared, cached image is never disposed with one level; the GPU upload is shared by source.
function ownTexture(texture: THREE.Texture) {
    const copy = texture.clone();
    copy.needsUpdate = true;
    return copy;
}

// Part du feuillage d'avant-plan qui dépasse au-dessus du cadre (mètres).
const FG_BLEED = 0.8;

// La profondeur d'une couche pour la brume : 1 au loin (parallaxe nulle), 0 au premier plan.
const hazeDepth = (spec: BackdropLayerSpec) => Math.max(0, 1 - spec.parallax / 0.7);

function layerTexture(texture: THREE.Texture, spec: BackdropLayerSpec, theme: string | undefined) {
    const look = theme ? BACKDROP_HAZES[theme] : undefined;
    if (!look || spec.blend === 'additive' || spec.name === 'sky' || typeof document === 'undefined')
        return ownTexture(texture);
    const hazed = hazedTexture(texture, look, spec.name === 'fg' ? 0 : hazeDepth(spec));
    hazed.wrapS = THREE.RepeatWrapping;
    hazed.wrapT = THREE.ClampToEdgeWrapping;
    hazed.anisotropy = texture.anisotropy;
    return hazed;
}

export function createBackdrop(data: BackdropData, theme?: string) {
    const { manifest, textures } = data;
    const root = new THREE.Group();
    root.name = 'Backdrop2D';
    const refY = manifest.refCameraY ?? 2.2;
    const layers = manifest.layers.map((spec, index) => {
        const height = spec.height ?? manifest.height;
        const period = spec.period ?? manifest.period;
        const material = new THREE.MeshBasicMaterial({
            map: layerTexture(required(textures[index], 'textures[index]'), spec, theme),
            transparent: !spec.opaque,
            depthWrite: false,
            depthTest: true,
            toneMapped: false,
            blending: spec.blend === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending,
            fog: false,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
        mesh.renderOrder = -100 + (spec.order ?? index);
        mesh.frustumCulled = false;
        mesh.position.z = spec.z ?? -30 + index;
        root.add(mesh);
        return { spec, mesh, material, height, period };
    });
    return {
        root,
        layers,
        update({
            cameraX = 0,
            cameraY = refY,
            viewW = 28,
            viewH = 16,
            reduced = false,
            time = 0,
        }: {
            cameraX?: number;
            cameraY?: number;
            viewW?: number;
            viewH?: number;
            reduced?: boolean;
            time?: number;
        }) {
            for (const layer of layers) {
                const { spec, mesh, height, period } = layer;
                const width = viewW * 1.3;
                const map = mesh.material.map as THREE.Texture;
                map.repeat.x = width / period;
                const sway = reduced || !spec.drift ? 0 : time * spec.drift;
                map.offset.x = (cameraX * spec.parallax + sway - width / 2) / period;
                mesh.scale.set(width, height, 1);
                mesh.position.x = cameraX;
                // Le feuillage d'avant-plan est accroché au bord haut de l'écran (il déborde un peu au-dessus), quelle que
                // soit la hauteur de la caméra ou le zoom : jamais de ciel visible au-dessus de lui.
                mesh.position.y =
                    spec.name === 'fg'
                        ? cameraY + viewH / 2 - height / 2 + FG_BLEED
                        : (spec.yBottom ?? -10) + height / 2 + (1 - (spec.py ?? 0.5)) * (cameraY - refY);
            }
        },
        dispose() {
            for (const layer of layers) {
                layer.mesh.geometry.dispose();
                layer.material.map?.dispose();
                layer.material.dispose();
            }
            root.parent?.remove(root);
        },
    };
}
