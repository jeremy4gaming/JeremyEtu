// Ressources partagées d'Echo v2 : un seul chargeur glTF (géométrie compressée meshopt, textures KTX2 / Basis
// transcodées vers le format compressé du GPU) et un seul chargeur de textures, avec un cache par adresse, un compteur
// de références et la libération de la mémoire du GPU.
//
// Les versions compressées sont produites par `tools/compress_assets.mjs` et listées dans
// `assets/echo2/compressed.json` (original → compressé, chemins depuis la racine du site) : le jeu charge la version
// compressée si elle existe, sinon l'originale. Le transcodeur Basis est servi depuis `assets/echo2/basis/`.

import * as THREE from 'three/webgpu';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** Racine du site (le jeu tourne dans /echo2/). */
const SITE = new URL('../', globalThis.location?.href ?? 'http://localhost/echo2/').href;
const MANIFEST = `${SITE}assets/echo2/compressed.json`;
const TRANSCODER = `${SITE}assets/echo2/basis/`;

interface Entry {
    promise: Promise<unknown>;
    refs: number;
    free: (value: unknown) => void;
}

const cache = new Map<string, Entry>();
let renderer: THREE.WebGPURenderer | null = null;
let gpuReady: Promise<unknown> = Promise.resolve();
let ktx2: KTX2Loader | null = null;
let manifest: Promise<Record<string, string>> | null = null;

/** À appeler une fois le moteur créé : le transcodeur KTX2 choisit le format selon le GPU (après `init()`). */
export function bindRenderer(next: THREE.WebGPURenderer, gpu: Promise<unknown>): void {
    renderer = next;
    gpuReady = gpu;
}

function readManifest(): Promise<Record<string, string>> {
    manifest ??= fetch(MANIFEST)
        .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
        .catch(() => ({}));
    return manifest;
}

/** Adresse de la version compressée, si l'outil l'a produite. */
export async function compressedUrl(url: string): Promise<string | null> {
    if (!url.startsWith(SITE)) return null;
    const target = (await readManifest())[url.slice(SITE.length)];
    return target ? SITE + target : null;
}

async function ktx2Loader(): Promise<KTX2Loader | null> {
    if (!renderer) return null;
    const bound = renderer;
    await gpuReady;
    if (!ktx2) {
        ktx2 = new KTX2Loader().setTranscoderPath(TRANSCODER);
        ktx2.detectSupport(bound);
    }
    return ktx2;
}

/** Prend une référence sur une ressource (chargée une seule fois). */
function acquire<T>(key: string, load: () => Promise<T>, free: (value: T) => void): Promise<T> {
    let entry = cache.get(key);
    if (!entry) {
        entry = { promise: load(), refs: 0, free: free as (value: unknown) => void };
        cache.set(key, entry);
        // Un échec ne reste pas en cache : un nouvel essai rechargera.
        entry.promise.catch(() => cache.get(key) === entry && cache.delete(key));
    }
    entry.refs += 1;
    return entry.promise as Promise<T>;
}

/** Rend une référence ; à zéro, la ressource quitte le cache et sa mémoire GPU est libérée. */
function release(key: string): void {
    const entry = cache.get(key);
    if (!entry) return;
    entry.refs -= 1;
    if (entry.refs > 0) return;
    cache.delete(key);
    entry.promise.then(entry.free, () => undefined);
}

function freeTexture(t: unknown): void {
    (t as THREE.Texture).dispose();
}

function freeGltf(value: unknown): void {
    (value as GLTF).scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        const materials = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of materials as THREE.Material[]) {
            for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
            m.dispose();
        }
    });
}

async function fetchGltf(url: string): Promise<GLTF> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const transcoder = await ktx2Loader();
    const packed = transcoder ? await compressedUrl(url) : null;
    if (transcoder) loader.setKTX2Loader(transcoder);
    if (packed) {
        try {
            return await loader.loadAsync(packed);
        } catch (e) {
            console.warn(`Echo v2 : version compressée illisible (${packed}), retour à l'originale`, e);
        }
    }
    return loader.loadAsync(url);
}

/** Modèle glTF (une référence de plus : rendre avec `releaseGltf`). */
export function loadGltf(url: string): Promise<GLTF> {
    return acquire(`gltf:${url}`, () => fetchGltf(url), freeGltf);
}

export function releaseGltf(url: string): void {
    release(`gltf:${url}`);
}

async function fetchTexture(url: string, srgb: boolean): Promise<THREE.Texture> {
    const transcoder = await ktx2Loader();
    const packed = transcoder ? await compressedUrl(url) : null;
    if (transcoder && packed) {
        try {
            return await transcoder.loadAsync(packed);
        } catch (e) {
            console.warn(`Echo v2 : texture compressée illisible (${packed}), retour à l'originale`, e);
        }
    }
    const t = await new THREE.TextureLoader().loadAsync(url);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
}

/** Texture (KTX2 si l'outil l'a produite, sinon l'image d'origine) ; une référence de plus (`releaseTexture`). */
export function loadTexture(url: string, srgb: boolean): Promise<THREE.Texture> {
    return acquire(`tex:${url}`, () => fetchTexture(url, srgb), freeTexture);
}

export function releaseTexture(url: string): void {
    release(`tex:${url}`);
}

/** Fin de partie : tout ce qui est en cache est libéré, et le transcodeur arrêté. */
export function disposeAssets(): void {
    for (const entry of cache.values()) entry.promise.then(entry.free, () => undefined);
    cache.clear();
    ktx2?.dispose();
    ktx2 = null;
    renderer = null;
    gpuReady = Promise.resolve();
}
