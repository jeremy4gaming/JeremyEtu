// Partage de la bibliothèque d'Echo v2 entre le site et le cache :
//   - `wwwroot/assets/echo2/lib/` ne contient que ce qu'utilise le jeu (ressources `core` du catalogue) ;
//   - le reste du catalogue, déjà encodé, attend dans `.cache/echo2-assets/built/` (non versionné, même arborescence).
// Marquer une ressource `core` dans AssetCatalog.ts puis relancer l'outil la « promeut » (déplacée sans réencodage) ;
// retirer la marque la renvoie au cache.

import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LIB, MODELS, SKIES, TEXTURES } from '../../Scripts/echo2/AssetCatalog.ts';
import { CACHE, WWW } from './polyhaven.ts';

export const BUILT = join(CACHE, 'built');

const coreIds = () => new Set([...TEXTURES, ...MODELS, ...SKIES].filter((a) => a.core).map((a) => a.id));

/** Racine de sortie d'une ressource : le site si le jeu l'utilise, sinon le cache. */
export function outRoot(core: boolean | undefined): string {
    return core ? WWW : BUILT;
}

/** Ressource d'un chemin de la bibliothèque (`tex/<id>`, `models/<id>`, `sky/<id>_<palier>.hdr`). */
export function assetOf(entry: string): string {
    return entry
        .replace(/^(tex|models)\//, '')
        .replace(/^sky\//, '')
        .replace(/_(1k|2k|4k)\.hdr$/, '');
}

function move(rel: string, from: string, to: string): number {
    const src = join(from, LIB, rel);
    if (!existsSync(src)) return 0;
    const dst = join(to, LIB, rel);
    mkdirSync(dirname(dst), { recursive: true });
    rmSync(dst, { recursive: true, force: true });
    renameSync(src, dst);
    return 1;
}

function entries(root: string): string[] {
    const lib = join(root, LIB);
    const list = (d: string) => (existsSync(join(lib, d)) ? readdirSync(join(lib, d)).map((n) => `${d}/${n}`) : []);
    return [...list('tex'), ...list('models'), ...list('sky')];
}

/** Déplace chaque ressource du bon côté ; renvoie le nombre de promotions et de retours au cache. */
export function syncCore(): { promoted: number; demoted: number } {
    const core = coreIds();
    let promoted = 0;
    let demoted = 0;
    for (const rel of entries(BUILT)) if (core.has(assetOf(rel))) promoted += move(rel, BUILT, WWW);
    for (const rel of entries(WWW)) if (!core.has(assetOf(rel))) demoted += move(rel, WWW, BUILT);
    return { promoted, demoted };
}
