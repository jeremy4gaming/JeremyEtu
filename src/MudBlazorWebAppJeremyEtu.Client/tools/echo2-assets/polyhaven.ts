// Téléchargement des sources Poly Haven (CC0) pour la bibliothèque d'Echo v2 : API publique
// https://api.polyhaven.com/files/<id>, fichiers mis en cache dans `.cache/echo2-assets/` (non versionné). Les fichiers
// téléchargés sont des données : on ne les exécute jamais, on les décode seulement (basisu, gltf-transform).

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLIENT = fileURLToPath(new URL('../../', import.meta.url));
export const CACHE = join(CLIENT, '.cache/echo2-assets');
export const WWW = join(CLIENT, 'wwwroot');

const API = 'https://api.polyhaven.com/files/';
const HEADERS = { 'User-Agent': 'echo2-asset-fetch/2.0' };

/** Une entrée de fichier de l'API (adresse, taille, fichiers inclus pour un glTF). */
export interface PhFile {
    url: string;
    size: number;
    include?: Record<string, { url: string; size: number }>;
}

/** Fichiers d'une ressource : carte → résolution → format → fichier. */
export type PhFiles = Record<string, Record<string, Record<string, PhFile>>>;

/** Le cache est lui-même ignoré par git (un `.gitignore` « * » à sa racine). */
export function ensureCache(): void {
    mkdirSync(CACHE, { recursive: true });
    const ignore = join(CLIENT, '.cache/.gitignore');
    if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
}

export async function phFiles(id: string): Promise<PhFiles> {
    const path = join(CACHE, 'api', `${id}.json`);
    if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')) as PhFiles;
    const r = await fetch(API + id, { headers: HEADERS });
    if (!r.ok) throw new Error(`Poly Haven : ${id} introuvable (${r.status})`);
    const text = await r.text();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return JSON.parse(text) as PhFiles;
}

/** Télécharge `url` vers `path` (sauté s'il existe déjà) ; renvoie la taille en octets. */
export async function download(url: string, path: string): Promise<number> {
    if (existsSync(path)) return readFileSync(path).length;
    if (!url.startsWith('https://dl.polyhaven.org/')) throw new Error(`adresse inattendue : ${url}`);
    const r = await fetch(url, { headers: HEADERS });
    if (!r.ok) throw new Error(`téléchargement refusé (${r.status}) : ${url}`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.part`, bytes);
    renameSync(`${path}.part`, path);
    return bytes.length;
}

/** Résolution Poly Haven d'un palier. */
export const RES: Record<string, string> = { '1k': '1k', '2k': '2k', '4k': '4k' };

/** Cartes PBR d'une texture : nom Poly Haven → nom court. */
export const TEXTURE_MAPS = { Diffuse: 'diff', nor_gl: 'nor', Rough: 'rough' } as const;

/** Fichier JPG d'une carte à une résolution (avec repli sur PNG). */
export function pickImage(files: PhFiles, map: string, res: string): PhFile {
    const entry = files[map]?.[res];
    const file = entry?.['jpg'] ?? entry?.['png'];
    if (!file) throw new Error(`carte ${map} absente en ${res}`);
    return file;
}

/** Ciel HDR à une résolution. */
export function pickHdr(files: PhFiles, res: string): PhFile {
    const file = files['hdri']?.[res]?.['hdr'];
    if (!file) throw new Error(`ciel absent en ${res}`);
    return file;
}

/** glTF d'un modèle à une résolution de textures (géométrie identique d'une résolution à l'autre). */
export function pickGltf(files: PhFiles, res: string): PhFile {
    const file = files['gltf']?.[res]?.['gltf'];
    if (!file) throw new Error(`glTF absent en ${res}`);
    return file;
}
